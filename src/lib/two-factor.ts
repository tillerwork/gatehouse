import {
  authErrorMessage,
  errorMessageFor,
  safeCallbackURL,
  translatedCodes,
} from "@/lib/auth-validation";
import {
  defaultTranslator,
  type MessageKey,
  type Translator,
} from "@/lib/i18n/translator";

/**
 * Shared pieces of two-factor authentication (TOTP with backup codes). Pure
 * and free of server-only imports, so the `/two-factor` page, the security
 * settings and the auth server all use them.
 *
 * The flow:
 * 1. In `/settings/security` a signed-in user confirms their password and
 *    calls Better Auth's `/two-factor/enable`. It stores an encrypted TOTP
 *    secret and encrypted backup codes, and returns the `otpauth://` URI
 *    (shown as a QR code, drawn in the browser) and the backup codes (shown
 *    once). 2FA is not on yet.
 * 2. The user enters a code from their authenticator app; `/two-factor/
 *    verify-totp` checks it and only then sets `twoFactorEnabled`. A user who
 *    never finishes setup can still sign in with their password alone.
 * 3. From then on, a correct email and password no longer sign the user in:
 *    Better Auth deletes the new session, sets a short-lived signed
 *    `two_factor` cookie and answers `{ twoFactorRedirect: true }`. The
 *    sign-in form sends the user to `TWO_FACTOR_PATH`, which posts a TOTP
 *    code (or a backup code) and gets the real session cookie back.
 * 4. A backup code works once: Better Auth removes it as it signs the user
 *    in. Regenerating the codes replaces all of them; turning 2FA off (with
 *    the password and a fresh session) deletes the secret and the codes.
 *
 * Only email and password sign-in asks for the second factor. OAuth sign-in
 * (GitHub, Google) is not challenged, because the provider does its own
 * authentication and may enforce its own 2FA.
 */

/** The second sign-in step, for users with 2FA on. */
export const TWO_FACTOR_PATH = "/two-factor";

/** Where 2FA is turned on and off. */
export const SECURITY_SETTINGS_PATH = "/settings/security";

/**
 * How long the user has to enter their code after a correct password, in
 * seconds (10 minutes). After that they must sign in again.
 */
export const TWO_FACTOR_CHALLENGE_TTL_SECONDS = 10 * 60;

/** How many backup codes a user gets each time they are generated. */
export const BACKUP_CODE_COUNT = 10;

/** Digits in a TOTP code (the authenticator app standard). */
export const TOTP_DIGITS = 6;

/**
 * Better Auth's `twoFactor` plugin options. `auth.ts` passes them on.
 *
 * - `issuer` is the name the authenticator app shows next to the code.
 * - The TOTP secret and the backup codes are encrypted with
 *   `BETTER_AUTH_SECRET` before they are stored (Better Auth's default,
 *   pinned here so it can't silently change).
 * - Better Auth also locks an account for 15 minutes after 10 wrong codes in
 *   a row, and ends a single sign-in attempt after 5 wrong codes.
 */
export function twoFactorPluginOptions(issuer: string) {
  return {
    issuer,
    twoFactorCookieMaxAge: TWO_FACTOR_CHALLENGE_TTL_SECONDS,
    totpOptions: { digits: TOTP_DIGITS },
    backupCodeOptions: {
      amount: BACKUP_CODE_COUNT,
      storeBackupCodes: "encrypted",
    },
  } as const;
}

/**
 * `/two-factor?callbackURL=<path>`, so the user still ends up where they
 * were going. An unsafe `callbackURL` is dropped (see `safeCallbackURL`).
 */
export function twoFactorPageURL(callbackURL: string | null): string {
  const safe = safeCallbackURL(callbackURL, "");
  if (!safe) return TWO_FACTOR_PATH;
  return `${TWO_FACTOR_PATH}?${new URLSearchParams({ callbackURL: safe })}`;
}

/** True when a sign-in answer asks for the second factor. */
export function isTwoFactorRedirect(data: unknown): boolean {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { twoFactorRedirect?: unknown }).twoFactorRedirect === true
  );
}

/**
 * The base32 secret inside an `otpauth://` URI, for people who type it into
 * their app instead of scanning the QR code. `null` when there is none.
 */
export function totpSecretFromURI(uri: string): string | null {
  try {
    const url = new URL(uri);
    if (url.protocol !== "otpauth:") return null;
    return url.searchParams.get("secret") || null;
  } catch {
    return null;
  }
}

/** Splits a base32 secret into groups of four, which is easier to type. */
export function formatTotpSecret(secret: string): string {
  return secret.match(/.{1,4}/g)?.join(" ") ?? secret;
}

/** A TOTP code as the user typed it, without spaces or dashes. */
export function normalizeTotpCode(code: string): string {
  return code.replace(/[\s-]/g, "");
}

/** Checks a TOTP code before it is sent; the server does the real check. */
export function validateTotpCode(
  code: string,
  { t }: Translator = defaultTranslator,
): string | undefined {
  const normalized = normalizeTotpCode(code);
  if (!normalized) return t("twoFactor.codeRequired");
  if (!new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(normalized)) {
    return t("twoFactor.codeFormat", { digits: TOTP_DIGITS });
  }
  return undefined;
}

/** Checks a backup code before it is sent (Better Auth's `xxxxx-xxxxx`). */
export function validateBackupCode(
  code: string,
  { t }: Translator = defaultTranslator,
): string | undefined {
  if (!code.trim()) return t("twoFactor.backupCodeRequired");
  return undefined;
}

type AuthClientError = {
  message?: string | null;
  status?: number;
  code?: string | null;
};

/**
 * The dictionary keys for the errors the 2FA endpoints answer with. Anything
 * else falls back to `authErrorMessage`.
 */
const TWO_FACTOR_ERROR_KEYS: Record<string, MessageKey> = {
  INVALID_CODE: "twoFactorError.INVALID_CODE",
  INVALID_BACKUP_CODE: "twoFactorError.INVALID_BACKUP_CODE",
  INVALID_TWO_FACTOR_COOKIE: "twoFactorError.INVALID_TWO_FACTOR_COOKIE",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE:
    "twoFactorError.TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE",
  ACCOUNT_TEMPORARILY_LOCKED: "twoFactorError.ACCOUNT_TEMPORARILY_LOCKED",
  INVALID_PASSWORD: "twoFactorError.INVALID_PASSWORD",
  SESSION_NOT_FRESH: "twoFactorError.SESSION_NOT_FRESH",
  TOTP_ALREADY_ENABLED: "twoFactorError.TOTP_ALREADY_ENABLED",
};

/** True when the user must start over at `/sign-in`. */
export function isTwoFactorSignInExpired(
  error: AuthClientError | null | undefined,
): boolean {
  return (
    error?.code === "INVALID_TWO_FACTOR_COOKIE" ||
    error?.code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE"
  );
}

/** Turns an error from a 2FA call into a message for the form. */
export function twoFactorErrorMessage(
  error: AuthClientError | null | undefined,
  translator: Translator = defaultTranslator,
): string {
  return errorMessageFor(
    error,
    {
      codes: translatedCodes(TWO_FACTOR_ERROR_KEYS, translator),
      // A locked account is a 429 with its own message.
      codesFirst: true,
      fallback: (other) => authErrorMessage(other, translator),
    },
    translator,
  );
}
