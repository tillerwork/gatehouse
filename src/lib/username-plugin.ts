import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import {
  USERNAME_ERROR_CODES,
  type UsernameOptions,
} from "better-auth/plugins";
import {
  INVALID_USERNAME,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  USERNAME_NOT_ON_SIGN_UP,
  isValidUsername,
  normalizeUsername,
  validateUsername,
} from "@/lib/username";

/** Better Auth's endpoint for signing in with a username and password. */
export const SIGN_IN_USERNAME_PATH = "/sign-in/username";

/**
 * Better Auth's endpoint that says whether a username is free. Listed in
 * `disabledPaths` in `auth.ts` (it answers 404), so nobody can check names
 * one by one without an account.
 */
export const IS_USERNAME_AVAILABLE_PATH = "/is-username-available";

const UPDATE_USER_PATH = "/update-user";
const SIGN_UP_EMAIL_PATH = "/sign-up/email";

/**
 * The options for Better Auth's `username` plugin, with the rules from
 * `username.ts`:
 *
 * - `usernameNormalization`: trimmed and lower case, so `Ada` and `ada` are
 *   the same name. Better Auth applies it before it saves and before it
 *   looks a username up at sign-in.
 * - `validationOrder.username: "post-normalization"`: the length and the
 *   validator see the normalized name, the one that is stored.
 * - `usernameValidator`: the app's rules, reserved names included. It runs
 *   for every write Better Auth makes, so a request that skips the form (or
 *   the guard below) is refused too.
 * - `displayUsername: false`: no second, mixed-case copy of the name; the
 *   lower-case username is what is shown.
 */
export function usernamePluginOptions() {
  return {
    minUsernameLength: USERNAME_MIN_LENGTH,
    maxUsernameLength: USERNAME_MAX_LENGTH,
    usernameNormalization: normalizeUsername,
    usernameValidator: isValidUsername,
    validationOrder: { username: "post-normalization" },
    displayUsername: false as const,
  } satisfies UsernameOptions;
}

function refuse(code: string, message: string): never {
  throw new APIError("BAD_REQUEST", { code, message });
}

/**
 * Runs before Better Auth's `username` plugin (it must come first in
 * `createAuth`):
 *
 * - `/update-user`: a `username` must be a string that passes
 *   `validateUsername`, or the answer is 400 `INVALID_USERNAME` with the
 *   reason (Better Auth's own answer would only say "Username is invalid").
 *   Nothing is saved. A taken name is left to Better Auth (400
 *   `USERNAME_IS_ALREADY_TAKEN`).
 * - `/sign-up/email`: a `username` (or `displayUsername`) is refused with 400
 *   `USERNAME_NOT_ON_SIGN_UP`. Sign-up answers the same for new and existing
 *   emails; a "username taken" answer there would let anyone test names.
 * - `/sign-in/username`: a username that breaks the rules cannot belong to
 *   anyone, so it gets the same 401 `INVALID_USERNAME_OR_PASSWORD` as an
 *   unknown one (Better Auth would answer 422 with the rule), after hashing
 *   the password as Better Auth does for an unknown username, so the answer
 *   takes about as long.
 */
export const enforceUsernameRules = createAuthMiddleware(async (ctx) => {
  const body = ctx.body as Record<string, unknown> | undefined;
  if (!body || typeof body !== "object" || Array.isArray(body)) return;

  if (ctx.path === SIGN_UP_EMAIL_PATH) {
    if (body.username !== undefined || body.displayUsername !== undefined) {
      refuse(
        USERNAME_NOT_ON_SIGN_UP,
        "Choose a username in your profile settings once you are signed in.",
      );
    }
    return;
  }

  if (ctx.path === UPDATE_USER_PATH) {
    if (body.username === undefined) return;
    if (typeof body.username !== "string") {
      refuse(INVALID_USERNAME, "Enter a username.");
    }
    const problem = validateUsername(body.username);
    if (problem) refuse(INVALID_USERNAME, problem);
    return;
  }

  if (ctx.path === SIGN_IN_USERNAME_PATH) {
    if (typeof body.username !== "string" || isValidUsername(body.username)) {
      return;
    }
    if (typeof body.password === "string" && body.password) {
      await ctx.context.password.hash(body.password);
    }
    throw APIError.from(
      "UNAUTHORIZED",
      USERNAME_ERROR_CODES.INVALID_USERNAME_OR_PASSWORD,
    );
  }
});

const GUARDED_PATHS = new Set([
  SIGN_UP_EMAIL_PATH,
  UPDATE_USER_PATH,
  SIGN_IN_USERNAME_PATH,
]);

/**
 * A small app plugin that adds `enforceUsernameRules` to sign-up,
 * `/update-user` and `/sign-in/username`. `createAuth` in `auth.ts`
 * installs it just before Better Auth's `username` plugin.
 */
export function usernameGuardPlugin() {
  return {
    id: "gatehouse-username",
    hooks: {
      before: [
        {
          matcher: (ctx) => GUARDED_PATHS.has(ctx.path ?? ""),
          handler: enforceUsernameRules,
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
