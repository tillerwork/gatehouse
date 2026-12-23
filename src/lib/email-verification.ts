/**
 * Shared pieces of the email verification flow. Pure and free of server-only
 * imports, so the `/verify-email` page and the auth server both use them.
 *
 * The flow: Better Auth emails a link to its own endpoint,
 * `<BETTER_AUTH_URL>/api/auth/verify-email?token=...&callbackURL=...`. That
 * endpoint checks the signed token, marks the email verified and redirects
 * to `callbackURL`; on a bad token it redirects to `callbackURL` with
 * `error=INVALID_TOKEN` or `error=TOKEN_EXPIRED` appended. The callback is
 * always `VERIFY_EMAIL_CALLBACK_URL`, so the user lands on `/verify-email`,
 * which shows the outcome.
 */

export const VERIFY_EMAIL_PATH = "/verify-email";

/** Where the verification endpoint sends the user after checking a link. */
export const VERIFY_EMAIL_CALLBACK_URL = `${VERIFY_EMAIL_PATH}?status=verified`;

/** How long a verification link stays valid, in seconds (one hour). */
export const VERIFICATION_TOKEN_TTL_SECONDS = 60 * 60;

/**
 * What `/verify-email` shows:
 * - `pending`: just signed up (or opened the page directly); check your inbox
 * - `verified`: the link worked
 * - `expired`: the link was genuine but too old
 * - `invalid`: the link was tampered with, mistyped or for another account
 */
export type VerifyEmailState = "pending" | "verified" | "expired" | "invalid";

/**
 * Reads the page state from its query string. An `error` always wins over
 * `status=verified`, because Better Auth appends the error to the callback
 * URL, which already carries `status=verified`.
 */
export function verifyEmailState(
  search: URLSearchParams | string,
): VerifyEmailState {
  const params =
    typeof search === "string" ? new URLSearchParams(search) : search;
  const error = params.get("error");
  if (error === "TOKEN_EXPIRED") return "expired";
  if (error) return "invalid";
  if (params.get("status") === "verified") return "verified";
  return "pending";
}

/**
 * Returns Better Auth's verification `url` with its `callbackURL` replaced by
 * `VERIFY_EMAIL_CALLBACK_URL`. Better Auth copies whatever `callbackURL` the
 * caller sent (or "/") into the link; pinning it means every link, whether
 * from sign-up or a resend, ends on the page that explains the result.
 */
export function withVerifyEmailCallback(url: string): string {
  const link = new URL(url);
  link.searchParams.set("callbackURL", VERIFY_EMAIL_CALLBACK_URL);
  return link.toString();
}
