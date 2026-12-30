import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { isPasswordCompromised } from "better-auth/plugins/haveibeenpwned";
import {
  BREACH_CHECK_TIMEOUT_MS,
  isBreachCheckedPath,
  newPasswordFrom,
  PASSWORD_COMPROMISED,
  PASSWORD_COMPROMISED_MESSAGE,
} from "@/lib/breached-password";

/** Answers whether a password is in a breach list; throws when it cannot tell. */
export type BreachLookup = (password: string) => Promise<boolean>;

export type BreachedPasswordOptions = {
  /** Off means no lookups at all. `createAuth` reads `BREACHED_PASSWORD_CHECK`. */
  enabled: boolean;
  /** Defaults to Better Auth's `isPasswordCompromised` (Have I Been Pwned). */
  lookup?: BreachLookup;
  /** Defaults to `BREACH_CHECK_TIMEOUT_MS`. */
  timeoutMs?: number;
  /** Where the fail-open line goes. Defaults to `console.warn`. */
  warn?: (message: string) => void;
};

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer in ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * A small app plugin that refuses new passwords found in Have I Been Pwned,
 * on sign-up, password reset and password change (`NEW_PASSWORD_FIELDS` in
 * `breached-password.ts`). `createAuth` in `auth.ts` installs it.
 *
 * It does the same lookup as Better Auth's `haveIBeenPwned` plugin, with
 * Better Auth's own `isPasswordCompromised` (only the first 5 characters of
 * the SHA-1 hash are sent), but fails open: Better Auth's plugin answers 500
 * to every sign-up and reset while the service is down, this one accepts the
 * password and logs why. The log line never holds the password.
 *
 * It is a `before` hook, so it runs ahead of Better Auth's own checks: a
 * breached password gets 400 `PASSWORD_COMPROMISED` even when the request
 * would have failed for another reason (no session, wrong current password,
 * bad reset token), and in every case nothing is saved. Sign-up answers the
 * same for a new and an existing email, so it reveals no accounts.
 */
export function breachedPasswordPlugin(options: BreachedPasswordOptions) {
  const lookup = options.lookup ?? isPasswordCompromised;
  const timeoutMs = options.timeoutMs ?? BREACH_CHECK_TIMEOUT_MS;
  const warn = options.warn ?? ((message: string) => console.warn(message));

  const rejectBreachedPassword = createAuthMiddleware(async (ctx) => {
    if (!isBreachCheckedPath(ctx.path)) return;
    const password = newPasswordFrom(ctx.path, ctx.body);
    if (password === undefined) return;

    let compromised: boolean;
    try {
      compromised = await withTimeout(lookup(password), timeoutMs);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "unknown error";
      warn(
        `[auth] breached-password check unavailable on ${ctx.path}, password accepted: ${reason}`,
      );
      return;
    }

    if (compromised) {
      throw new APIError("BAD_REQUEST", {
        code: PASSWORD_COMPROMISED,
        message: PASSWORD_COMPROMISED_MESSAGE,
      });
    }
  });

  return {
    id: "gatehouse-breached-password",
    hooks: {
      before: options.enabled
        ? [
            {
              matcher: (ctx) => isBreachCheckedPath(ctx.path),
              handler: rejectBreachedPassword,
            },
          ]
        : [],
    },
  } satisfies BetterAuthPlugin;
}
