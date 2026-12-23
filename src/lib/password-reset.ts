/**
 * Shared pieces of the password reset flow. Pure and free of server-only
 * imports, so the `/forgot-password` and `/reset-password` pages and the
 * auth server all use them.
 *
 * The flow:
 * 1. `/forgot-password` posts the email to Better Auth's
 *    `/api/auth/request-password-reset`. The answer is the same whether or
 *    not the address has an account; only a real account gets an email.
 * 2. The email links to Better Auth's own endpoint,
 *    `<BETTER_AUTH_URL>/api/auth/reset-password/<token>?callbackURL=...`. It
 *    checks the token and redirects to `callbackURL` with `?token=<token>`,
 *    or with `?error=INVALID_TOKEN` when the token is unknown, used or
 *    expired. The callback is always `RESET_PASSWORD_PATH`.
 * 3. `/reset-password` reads the token and posts the new password to
 *    `/api/auth/reset-password`. The token is deleted as the password is
 *    saved, so it works once, and every session of the user is revoked.
 */

export const FORGOT_PASSWORD_PATH = "/forgot-password";

/** Where the emailed link sends the user, with `?token=` or `?error=`. */
export const RESET_PASSWORD_PATH = "/reset-password";

/** How long a reset link stays valid, in seconds (one hour). */
export const RESET_PASSWORD_TOKEN_TTL_SECONDS = 60 * 60;

/**
 * What `/reset-password` shows:
 * - `ready`: the link was checked and carries a token; ask for a new password
 * - `invalid`: the link was unknown, already used or expired, or the page
 *   was opened without one
 */
export type ResetPasswordState =
  { state: "ready"; token: string } | { state: "invalid" };

/**
 * Reads the page state from its query string. An `error` always wins, and a
 * missing or blank token counts as invalid.
 */
export function resetPasswordState(
  search: URLSearchParams | string,
): ResetPasswordState {
  const params =
    typeof search === "string" ? new URLSearchParams(search) : search;
  if (params.get("error")) return { state: "invalid" };
  const token = params.get("token")?.trim();
  if (!token) return { state: "invalid" };
  return { state: "ready", token };
}

/**
 * Returns Better Auth's reset `url` with its `callbackURL` replaced by
 * `RESET_PASSWORD_PATH`. Better Auth copies whatever `redirectTo` the caller
 * sent into the link; pinning it means every link ends on the page that
 * asks for the new password, whatever the request asked for.
 */
export function withResetPasswordCallback(url: string): string {
  const link = new URL(url);
  link.searchParams.set("callbackURL", RESET_PASSWORD_PATH);
  return link.toString();
}
