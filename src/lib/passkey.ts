import { authErrorMessage } from "@/lib/auth-validation";
import {
  defaultTranslator,
  type MessageKey,
  type Translator,
} from "@/lib/i18n/translator";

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
export const PASSKEY_NAME_MESSAGE = defaultTranslator.t("passkey.nameRule", {
  max: PASSKEY_NAME_MAX_LENGTH,
});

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

/** Dictionary keys for the passkey errors users can do something about. */
const PASSKEY_ERROR_KEYS: Record<string, MessageKey> = {
  SESSION_NOT_FRESH: "passkeyError.SESSION_NOT_FRESH",
  ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED:
    "passkeyError.PREVIOUSLY_REGISTERED",
  PREVIOUSLY_REGISTERED: "passkeyError.PREVIOUSLY_REGISTERED",
  FAILED_TO_VERIFY_REGISTRATION: "passkeyError.FAILED_TO_VERIFY_REGISTRATION",
  PASSKEY_NOT_FOUND: "passkeyError.PASSKEY_NOT_FOUND",
  AUTHENTICATION_FAILED: "passkeyError.AUTHENTICATION_FAILED",
  CHALLENGE_NOT_FOUND: "passkeyError.CHALLENGE_NOT_FOUND",
};

/**
 * Turns a passkey error into a message for the page: the cases above (and a
 * bad name) get plain advice, anything else goes through `authErrorMessage`
 * (which also covers 429 and network failures).
 */
export function passkeyErrorMessage(
  error: PasskeyClientError | null | undefined,
  translator: Translator = defaultTranslator,
): string {
  if (error?.status === 429) return authErrorMessage(error, translator);
  if (error?.code === INVALID_PASSKEY_NAME) {
    return translator.t("passkey.nameRule", { max: PASSKEY_NAME_MAX_LENGTH });
  }
  const key =
    error?.code && Object.hasOwn(PASSKEY_ERROR_KEYS, error.code)
      ? PASSKEY_ERROR_KEYS[error.code]
      : undefined;
  return key ? translator.t(key) : authErrorMessage(error, translator);
}
