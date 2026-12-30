import { getAuthenticatorName, type passkey } from "@better-auth/passkey";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import {
  INVALID_PASSKEY_NAME,
  normalizePasskeyName,
  PASSKEY_NAME_MESSAGE,
  PASSKEY_PATHS,
  passkeyRelyingParty,
} from "@/lib/passkey";

type PasskeyOptions = NonNullable<Parameters<typeof passkey>[0]>;

/** What the plugin needs from `auth.ts`. */
export type PasskeyPluginDeps = {
  /** `BETTER_AUTH_URL`: its host name is the relying party ID, its origin the only allowed origin. */
  baseURL: string;
  /** Shown by the browser and the authenticator as the site's name. */
  appName: string;
};

/**
 * The options for Better Auth's `passkey` plugin:
 *
 * - The relying party ID and the expected origin come from `BETTER_AUTH_URL`
 *   (`passkeyRelyingParty`), never from the request, so an answer signed
 *   for another site or origin is refused.
 * - The authenticator must verify the user (`userVerification: "required"`:
 *   fingerprint, face or PIN), and Better Auth refuses answers without that
 *   flag, at registration and at sign-in. A passkey is then two factors on
 *   its own, which is why it may sign in accounts with two-factor
 *   authentication (see `passkey.ts`).
 * - Discoverable credentials are preferred (`residentKey: "preferred"`), so
 *   "Sign in with a passkey" works without typing an email first.
 * - Registration keeps Better Auth's default: it needs a signed-in, fresh
 *   session (`registration.requireSession`), so passkeys are only added to
 *   an account that already exists.
 */
export function passkeyPluginOptions(deps: PasskeyPluginDeps): PasskeyOptions {
  const { rpID, origin } = passkeyRelyingParty(deps.baseURL);
  return {
    rpID,
    rpName: deps.appName,
    origin,
    authenticatorSelection: {
      residentKey: "preferred",
      userVerification: "required",
    },
  };
}

/** The label a passkey is shown with: its name, else the authenticator's. */
export function passkeyLabel(passkey: {
  name?: string | null;
  aaguid?: string | null;
}): string {
  return (
    passkey.name?.trim() || getAuthenticatorName(passkey.aaguid) || "Passkey"
  );
}

function refuseName(): never {
  throw new APIError("BAD_REQUEST", {
    code: INVALID_PASSKEY_NAME,
    message: PASSKEY_NAME_MESSAGE,
  });
}

/**
 * A Better Auth `before` hook for the passkey endpoints that take a name:
 *
 * - `/passkey/verify-registration` and `/passkey/update-passkey`: the name
 *   is required and held to `normalizePasskeyName` (1 to 64 characters,
 *   saved trimmed). Better Auth alone accepts any length, and no name at
 *   registration.
 * - `/passkey/generate-register-options`: the passkey's name is blanked in
 *   the query. Better Auth would otherwise hand it to the
 *   authenticator as the account's user name, so the password manager
 *   would list "Work laptop" instead of the user's email.
 *
 * Nothing is saved for a refused name, and the session checks of the
 * endpoints still run after this hook.
 */
export const enforcePasskeyRules = createAuthMiddleware(async (ctx) => {
  if (ctx.path === PASSKEY_PATHS.registerOptions) {
    const query = ctx.query as Record<string, unknown> | undefined;
    if (!query?.name) return;
    // Better Auth merges a hook's context into the request's, so a key
    // cannot be removed; an empty name makes it fall back to the user's.
    return { context: { query: { ...query, name: "" } } };
  }

  const body = ctx.body as Record<string, unknown> | undefined;
  if (!body || typeof body !== "object" || Array.isArray(body)) refuseName();
  if (typeof body.name !== "string") refuseName();
  const name = normalizePasskeyName(body.name);
  if (name === null) refuseName();
  return { context: { body: { ...body, name } } };
});

const GUARDED_PATHS: ReadonlySet<string> = new Set([
  PASSKEY_PATHS.registerOptions,
  PASSKEY_PATHS.verifyRegistration,
  PASSKEY_PATHS.update,
]);

/**
 * A small app plugin that adds `enforcePasskeyRules` to Better Auth's
 * passkey endpoints. `createAuth` in `auth.ts` installs it.
 */
export function passkeyGuardPlugin() {
  return {
    id: "gatehouse-passkey-guard",
    hooks: {
      before: [
        {
          matcher: (ctx) => GUARDED_PATHS.has(ctx.path ?? ""),
          handler: enforcePasskeyRules,
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
