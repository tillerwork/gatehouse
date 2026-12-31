import { authErrorMessage, safeCallbackURL } from "@/lib/auth-validation";
import { ADD_ACCOUNT_PARAM } from "@/lib/device-accounts";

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
 * With `addAccount`, the URL keeps `addAccount=1` so a user adding a second
 * account in the same browser is let through to the code step (see
 * `device-accounts.ts`).
 */
export function twoFactorPageURL(
  callbackURL: string | null,
  { addAccount = false }: { addAccount?: boolean } = {},
): string {
  const params = new URLSearchParams();
  const safe = safeCallbackURL(callbackURL, "");
  if (safe) params.set("callbackURL", safe);
  if (addAccount) params.set(ADD_ACCOUNT_PARAM, "1");
  const query = params.toString();
  return query ? `${TWO_FACTOR_PATH}?${query}` : TWO_FACTOR_PATH;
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
export function validateTotpCode(code: string): string | undefined {
  const normalized = normalizeTotpCode(code);
  if (!normalized) return "Enter the code from your authenticator app.";
  if (!new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(normalized)) {
    return `Enter the ${TOTP_DIGITS}-digit code from your authenticator app.`;
  }
  return undefined;
}

/** Checks a backup code before it is sent (Better Auth's `xxxxx-xxxxx`). */
export function validateBackupCode(code: string): string | undefined {
  if (!code.trim()) return "Enter one of your backup codes.";
  return undefined;
}

type AuthClientError = {
  message?: string | null;
  status?: number;
  code?: string | null;
};

/**
 * Messages for the errors the 2FA endpoints answer with. Anything else falls
 * back to `authErrorMessage`.
 */
const TWO_FACTOR_ERROR_MESSAGES: Record<string, string> = {
  INVALID_CODE: "That code is not right. Check your app and try again.",
  INVALID_BACKUP_CODE:
    "That backup code is not right, or it has already been used.",
  INVALID_TWO_FACTOR_COOKIE:
    "Your sign-in has expired. Sign in again with your email and password.",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE:
    "Too many wrong codes. Sign in again with your email and password.",
  ACCOUNT_TEMPORARILY_LOCKED:
    "Too many wrong codes. Your account is locked for a few minutes; try again later.",
  INVALID_PASSWORD: "That password is not right.",
  SESSION_NOT_FRESH:
    "For your security, sign out and sign in again before changing this.",
  TOTP_ALREADY_ENABLED: "Two-factor authentication is already on.",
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
): string {
  const known = error?.code ? TWO_FACTOR_ERROR_MESSAGES[error.code] : undefined;
  return known ?? authErrorMessage(error);
}
