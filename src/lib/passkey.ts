import { authErrorMessage } from "@/lib/auth-validation";

/**
 * Shared pieces of the passkey (WebAuthn) flow. Pure and free of server-only
 * imports, so the settings page, the sign-in page and the auth server all
 * use them.
 *
 * The flow:
 * 1. A signed-in user adds a passkey on `/settings/security`
 *    (`authClient.passkey.addPasskey`). Better Auth hands the browser a
 *    challenge (`/passkey/generate-register-options`, which needs a fresh
 *    session), the browser asks the authenticator (Touch ID, Windows Hello,
 *    a phone or a security key) to make a key pair, and Better Auth checks
 *    the answer (`/passkey/verify-registration`) before saving the public
 *    key with the name the user typed. The private key never leaves the
 *    authenticator.
 * 2. On `/sign-in`, "Sign in with a passkey" (`authClient.signIn.passkey`)
 *    gets a challenge (`/passkey/generate-authenticate-options`), lets the
 *    browser pick one of the user's passkeys for this site and sends the
 *    signed answer to `/passkey/verify-authentication`, which signs the user
 *    in.
 * 3. Every challenge is tied to the browser by a signed, `HttpOnly` cookie,
 *    lasts 5 minutes and works once.
 *
 * Passkeys are bound to a relying party: the host name of `BETTER_AUTH_URL`
 * (`rpID`) and its origin. Answers made for any other site or origin are
 * refused, which is what makes passkeys resistant to phishing. Changing the
 * host name of `BETTER_AUTH_URL` later makes existing passkeys stop working.
 *
 * The authenticator must verify the user (fingerprint, face or PIN;
 * `userVerification: "required"`), so a passkey is something the user has
 * and something they are or know. That is why a passkey signs in an account
 * with two-factor authentication without asking for a code, unlike a magic
 * link (see `magic-link.ts`). Banned accounts cannot sign in with one.
 */

/** Where passkeys are managed. */
export const PASSKEY_SETTINGS_PATH = "/settings/security";

/** The most characters a passkey name may have. */
export const PASSKEY_NAME_MAX_LENGTH = 64;

/** Better Auth's paths for the passkey endpoints, relative to `/api/auth`. */
export const PASSKEY_PATHS = {
  registerOptions: "/passkey/generate-register-options",
  verifyRegistration: "/passkey/verify-registration",
  authenticateOptions: "/passkey/generate-authenticate-options",
  verifyAuthentication: "/passkey/verify-authentication",
  list: "/passkey/list-user-passkeys",
  delete: "/passkey/delete-passkey",
  update: "/passkey/update-passkey",
} as const;

/** The 400 code the server answers when a passkey name breaks the rules. */
export const INVALID_PASSKEY_NAME = "INVALID_PASSKEY_NAME";

/** Shown under the name field and sent with a 400 for a bad name. */
export const PASSKEY_NAME_MESSAGE = `Give the passkey a name of 1 to ${PASSKEY_NAME_MAX_LENGTH} characters.`;

/**
 * The relying party every passkey is made for: the host name and origin of
 * `BETTER_AUTH_URL`. `passkey-plugin.ts` passes both to Better Auth, so they
 * never come from the request.
 */
export function passkeyRelyingParty(baseURL: string): {
  rpID: string;
  origin: string;
} {
  const url = new URL(baseURL);
  return { rpID: url.hostname, origin: url.origin };
}

/** Trims a passkey name; returns `null` when the result breaks the rules. */
export function normalizePasskeyName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > PASSKEY_NAME_MAX_LENGTH) {
    return null;
  }
  return trimmed;
}

/** The error to show for a passkey name, or `undefined` when it is fine. */
export function validatePasskeyName(name: string): string | undefined {
  return normalizePasskeyName(name) === null ? PASSKEY_NAME_MESSAGE : undefined;
}

/**
 * True when this browser can use passkeys at all (it has the WebAuthn API).
 * Only call it in the browser, after the first render: the server cannot
 * know, so pages render without the passkey parts and add them afterwards.
 */
export function browserSupportsPasskeys(
  scope: { PublicKeyCredential?: unknown } = globalThis,
): boolean {
  return typeof scope.PublicKeyCredential === "function";
}

/** An error from Better Auth's passkey client or the passkey endpoints. */
export type PasskeyClientError = {
  message?: string | null;
  status?: number;
  code?: string | null;
};

/** The error codes Better Auth's client gives a ceremony the user ended. */
const CANCELLED_CODES = new Set(["ERROR_CEREMONY_ABORTED", "AUTH_CANCELLED"]);

/**
 * True when a passkey ceremony ended in the browser: the user closed its
 * dialog, it timed out, or no passkey was picked. Nothing reached the
 * server, so the forms show a short note instead of an error. Better Auth's
 * client reports these as `ERROR_CEREMONY_ABORTED` or `AUTH_CANCELLED`, or
 * passes on the browser's `NotAllowedError` message ("The operation either
 * timed out or was not allowed").
 */
export function isPasskeyCancelled(
  error: PasskeyClientError | null | undefined,
): boolean {
  if (!error) return false;
  if (error.code && CANCELLED_CODES.has(error.code)) return true;
  return /cancelled|timed out or was not allowed|NotAllowedError/i.test(
    error.message ?? "",
  );
}

/** Messages for the passkey errors users can do something about. */
const PASSKEY_ERROR_MESSAGES: Record<string, string> = {
  SESSION_NOT_FRESH:
    "For your security, sign out and sign in again before adding a passkey.",
  ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED:
    "This passkey is already on your account.",
  PREVIOUSLY_REGISTERED: "This passkey is already on your account.",
  FAILED_TO_VERIFY_REGISTRATION:
    "The passkey could not be added. Make sure your device asks for your fingerprint, face or PIN, then try again.",
  PASSKEY_NOT_FOUND:
    "That passkey is not on any account here. Sign in another way, then add it in your security settings.",
  AUTHENTICATION_FAILED:
    "That passkey did not work. Try again, or sign in another way.",
  CHALLENGE_NOT_FOUND: "That took too long. Try again.",
  [INVALID_PASSKEY_NAME]: PASSKEY_NAME_MESSAGE,
};

/**
 * Turns a passkey error into a message for the page: the cases above get
 * plain advice, anything else goes through `authErrorMessage` (which also
 * covers 429 and network failures).
 */
export function passkeyErrorMessage(
  error: PasskeyClientError | null | undefined,
): string {
  if (error?.status === 429) return authErrorMessage(error);
  const known = error?.code ? PASSKEY_ERROR_MESSAGES[error.code] : undefined;
  return known ?? authErrorMessage(error);
}
