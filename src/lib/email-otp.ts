import { defaultTranslator, type Translator } from "@/lib/i18n/translator";

/**
 * Shared pieces of the email code (email OTP) sign-in flow. Pure and free of
 * server-only imports, so the sign-in page and the auth server both use
 * them.
 *
 * The flow:
 * 1. On `/sign-in`, "Email me a code" posts the email to Better Auth's
 *    `/api/auth/email-otp/send-verification-otp` with `type: "sign-in"`
 *    (`authClient.emailOtp.sendVerificationOtp`). The answer is the same
 *    `{ success: true }` for every address. A code is emailed only when the
 *    address belongs to an account that may use it: unknown addresses get
 *    nothing (codes never create an account), banned accounts get nothing,
 *    and accounts with two-factor authentication get a short note saying to
 *    sign in with their password and code instead.
 * 2. The form moves on to a code step. The user types the code from the
 *    email and the form posts it to `/api/auth/sign-in/email-otp`
 *    (`authClient.signIn.emailOtp`), which signs them in and the form then
 *    goes to the page they were trying to reach.
 * 3. A code has `EMAIL_OTP_LENGTH` digits, works once and for
 *    `EMAIL_OTP_TTL_SECONDS`, and allows `EMAIL_OTP_ALLOWED_ATTEMPTS` tries:
 *    after that many wrong codes it is deleted and a new one must be asked
 *    for. Asking again replaces the previous code. Only a hash of the code
 *    is stored, so a copy of the database holds no working codes.
 *
 * Entering a code proves the user controls the inbox, so an account whose
 * email was not verified yet becomes verified; Better Auth then removes any
 * password or linked account it had before (whoever set those never proved
 * they own the address) and ends its sessions, as with sign-in links.
 *
 * Only sign-in codes are on. The plugin's other uses (verifying an email,
 * resetting a password or changing an email by code) stay off: the app does
 * those with links, and every extra way in is one more thing to defend.
 */

/** Digits in a code. */
export const EMAIL_OTP_LENGTH = 6;

/** How long a code stays valid, in seconds (5 minutes). */
export const EMAIL_OTP_TTL_SECONDS = 5 * 60;

/** Wrong codes allowed before the code is thrown away. */
export const EMAIL_OTP_ALLOWED_ATTEMPTS = 3;

/** The only kind of code the app sends. */
export const EMAIL_OTP_SIGN_IN_TYPE = "sign-in";

/** Better Auth's path for asking for a code, relative to `/api/auth`. */
export const EMAIL_OTP_SEND_PATH = "/email-otp/send-verification-otp";

/** Better Auth's path for signing in with a code, relative to `/api/auth`. */
export const EMAIL_OTP_SIGN_IN_PATH = "/sign-in/email-otp";

/**
 * The email OTP plugin's endpoints the app does not use. They go in
 * Better Auth's `disabledPaths`, so they answer 404.
 */
export const EMAIL_OTP_DISABLED_PATHS = [
  "/email-otp/check-verification-otp",
  "/email-otp/verify-email",
  "/email-otp/request-password-reset",
  "/forget-password/email-otp",
  "/email-otp/reset-password",
  "/email-otp/request-email-change",
  "/email-otp/change-email",
] as const;

/** The error code for asking for any code other than a sign-in code. */
export const EMAIL_OTP_INVALID_TYPE = "INVALID_OTP_TYPE";

/**
 * The error code a correct code gets when its account turned on two-factor
 * authentication after the code was sent. Codes do not ask for the second
 * factor, so they never sign in an account that has one.
 */
export const EMAIL_OTP_TWO_FACTOR_REQUIRED = "TWO_FACTOR_REQUIRED";

/**
 * Shown when the code field is empty or not `EMAIL_OTP_LENGTH` digits (the
 * English text; `validateEmailOtp` gives it in the page's language).
 */
export const INVALID_CODE_FORMAT_MESSAGE = defaultTranslator.t(
  "emailOtp.invalidFormat",
  { length: EMAIL_OTP_LENGTH },
);

/**
 * The code as typed, without the spaces and dashes people add when they
 * copy it (`123 456`, `123-456`).
 */
export function normalizeEmailOtp(input: string): string {
  return input.replace(/[\s-]/g, "");
}

/** A message for a code that cannot be right, or `undefined` when it may be. */
export function validateEmailOtp(
  code: string,
  { t }: Translator = defaultTranslator,
): string | undefined {
  const pattern = new RegExp(`^\\d{${EMAIL_OTP_LENGTH}}$`);
  return pattern.test(normalizeEmailOtp(code))
    ? undefined
    : t("emailOtp.invalidFormat", { length: EMAIL_OTP_LENGTH });
}

/** The parts of an auth client error the messages below read. */
type EmailOtpError = {
  status?: number;
  code?: string;
  message?: string;
};

/**
 * The message the code step shows for a failed sign-in, or `null` when the
 * error is not one of the code errors (the form then falls back to
 * `authErrorMessage`). Better Auth's own messages ("Invalid OTP") are not
 * written for end users, so each code gets its own.
 */
export function emailOtpErrorMessage(
  error: EmailOtpError | null | undefined,
  { t }: Translator = defaultTranslator,
): string | null {
  switch (error?.code) {
    case "INVALID_OTP":
      return t("emailOtpError.INVALID_OTP");
    case "OTP_EXPIRED":
      return t("emailOtpError.OTP_EXPIRED");
    case "TOO_MANY_ATTEMPTS":
      return t("emailOtpError.TOO_MANY_ATTEMPTS");
    case EMAIL_OTP_TWO_FACTOR_REQUIRED:
      return t("emailOtpError.TWO_FACTOR_REQUIRED");
    case "BANNED_USER":
      return t("error.banned");
    default:
      return null;
  }
}

/**
 * True when the code the user has can no longer work, so the form should
 * send them back to ask for a new one rather than let them retype it.
 */
export function needsNewEmailOtp(
  error: EmailOtpError | null | undefined,
): boolean {
  return error?.code === "OTP_EXPIRED" || error?.code === "TOO_MANY_ATTEMPTS";
}
