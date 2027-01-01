import { errorMessageFor, validateEmail } from "@/lib/auth-validation";

/**
 * Shared pieces of the change-email flow. Pure and free of server-only
 * imports, so the profile settings page and the auth server both use them.
 *
 * The flow (Better Auth's `user.changeEmail`, enabled in `auth.ts`):
 * 1. On `/settings/profile` the signed-in user types a new address
 *    (`ChangeEmailForm`), which calls `authClient.changeEmail` over HTTP, so
 *    the stricter limit for `/change-email` in `rate-limit.ts` applies.
 * 2. Better Auth answers `{ status: true }` and emails a signed link to the
 *    new address. The account keeps its current email until the link is
 *    opened; nothing is stored for the pending change (the link is a signed
 *    token holding the current and the new address and the user id).
 * 3. Opening the link (`/api/auth/verify-email?token=...`) changes the email
 *    and redirects to `CHANGE_EMAIL_CALLBACK_URL`, where the page says it
 *    worked. The new address counts as verified when the old one was.
 *
 * What protects it:
 * - An address that already belongs to another account gets the same
 *   `{ status: true }` answer, and no email is sent, so the form never
 *   reveals whether (or whose) account uses it.
 * - The link only works for the account that asked: Better Auth checks the
 *   user id in the token, that the account still has the email it had when
 *   the link was made (so a used link, or one made before another change,
 *   is refused), and, when someone is signed in, that it is that user.
 *   Bad links land back on the page with `error=INVALID_TOKEN` (or
 *   `TOKEN_EXPIRED` after `VERIFICATION_TOKEN_TTL_SECONDS`), and the email
 *   stays as it was.
 * - The link does not sign anyone in.
 */

/** The profile settings page, where the email is changed. */
export const PROFILE_SETTINGS_PATH = "/settings/profile";

/** Where the change-email link sends the user once Better Auth checked it. */
export const CHANGE_EMAIL_CALLBACK_URL = `${PROFILE_SETTINGS_PATH}?email=changed`;

/**
 * What the profile page says about a change-email link:
 * - `none`: no link was opened (a normal visit)
 * - `changed`: the link worked; the account uses the new address
 * - `expired`: the link was genuine but too old
 * - `invalid`: the link was tampered with, already used, or for another account
 */
export type ChangeEmailState = "none" | "changed" | "expired" | "invalid";

/**
 * Reads the state from the page's query string. An `error` wins over
 * `email=changed`, because Better Auth appends the error to the callback
 * URL, which already carries `email=changed`.
 */
export function changeEmailState(
  search: URLSearchParams | string,
): ChangeEmailState {
  const params =
    typeof search === "string" ? new URLSearchParams(search) : search;
  const error = params.get("error");
  if (error === "TOKEN_EXPIRED") return "expired";
  if (error) return "invalid";
  if (params.get("email") === "changed") return "changed";
  return "none";
}

/**
 * Whether a token Better Auth hands to `sendVerificationEmail` is for an
 * email change rather than a sign-up verification: only change-email tokens
 * carry `updateTo`, the new address. Used only to pick the email's wording
 * and landing page; Better Auth checks the token's signature when the link
 * is opened, so a malformed token here just means "not a change".
 */
export function isChangeEmailToken(token: string): boolean {
  const payload = token.split(".")[1];
  if (!payload) return false;
  try {
    const base64 = payload.replaceAll("-", "+").replaceAll("_", "/");
    const json: unknown = JSON.parse(atob(base64));
    return (
      typeof json === "object" &&
      json !== null &&
      typeof (json as { updateTo?: unknown }).updateTo === "string"
    );
  } catch {
    return false;
  }
}

/**
 * Returns Better Auth's change-email `url` with its `callbackURL` replaced
 * by `CHANGE_EMAIL_CALLBACK_URL`, so every link lands on the page that
 * explains the result, whatever callback the client sent.
 */
export function withChangeEmailCallback(url: string): string {
  const link = new URL(url);
  link.searchParams.set("callbackURL", CHANGE_EMAIL_CALLBACK_URL);
  return link.toString();
}

/**
 * Client-side check of the new address: a valid email that differs from the
 * current one (ignoring case and spaces, as Better Auth lowercases it).
 */
export function validateNewEmail(
  newEmail: string,
  currentEmail: string,
): string | undefined {
  const invalid = validateEmail(newEmail);
  if (invalid) return invalid;
  if (newEmail.trim().toLowerCase() === currentEmail.trim().toLowerCase()) {
    return "That is already your email address.";
  }
  return undefined;
}

type ChangeEmailError = {
  code?: string | null;
  message?: string | null;
  status?: number;
};

/** What the form shows for a failed `/change-email` request. */
export function changeEmailErrorMessage(
  error: ChangeEmailError | null | undefined,
): string {
  return errorMessageFor(error, {
    tooManyRequests: "Too many requests. Wait a few minutes and try again.",
    sessionEnded: "Your session has ended. Sign in again to change your email.",
    // Better Auth's answer when the new address is the current one.
    fallback: (other) =>
      other?.message === "Email is the same"
        ? "That is already your email address."
        : "Something went wrong. Please try again.",
  });
}
