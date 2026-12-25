/**
 * Session lifetime and cookie settings for Better Auth, set explicitly here
 * instead of relying on Better Auth's implicit defaults. `authOptions` in
 * `auth.ts` passes them on; `proxy.ts` uses `COOKIE_PREFIX` to find the
 * session cookie. Nothing in this file is secret or server-only.
 *
 * Sessions:
 * - A session lasts `SESSION_EXPIRES_IN_SECONDS` (7 days) from its last
 *   refresh. Signing out, a password reset or revoking it ends it sooner.
 * - When a session older than `SESSION_UPDATE_AGE_SECONDS` (1 day) is used,
 *   Better Auth moves its expiry to now + 7 days, so someone active at least
 *   once a week stays signed in and an idle session ends after 7 days.
 * - A session counts as fresh for `SESSION_FRESH_AGE_SECONDS` (1 day) after
 *   sign-in. Sensitive actions that require a fresh session (such as
 *   unlinking an account) ask an older session to sign in again.
 *
 * Cookies:
 * - Names start with `COOKIE_PREFIX` (`gatehouse.session_token`, ...).
 * - Every auth cookie is `HttpOnly` (not readable from JavaScript),
 *   `SameSite=Lax` (not sent on cross-site POSTs or subresource requests)
 *   and `Path=/`.
 * - Cookies are `Secure` (sent over HTTPS only) and get the `__Secure-`
 *   name prefix whenever `shouldUseSecureCookies` says so: always when
 *   `BETTER_AUTH_URL` is HTTPS, and always in production except on a
 *   loopback address (a production build run locally over plain HTTP).
 */

const DAY_IN_SECONDS = 60 * 60 * 24;

/** How long a session lasts without being used. */
export const SESSION_EXPIRES_IN_SECONDS = 7 * DAY_IN_SECONDS;

/** How old a session must be before using it extends its expiry. */
export const SESSION_UPDATE_AGE_SECONDS = DAY_IN_SECONDS;

/** How long after sign-in a session counts as fresh. */
export const SESSION_FRESH_AGE_SECONDS = DAY_IN_SECONDS;

/** The first part of every auth cookie name. */
export const COOKIE_PREFIX = "gatehouse";

/**
 * The session cookie's name without the `__Secure-` prefix that is added
 * when cookies are secure.
 */
export const SESSION_COOKIE_NAME = `${COOKIE_PREFIX}.session_token`;

/** Better Auth's `session` options. */
export const sessionOptions = {
  expiresIn: SESSION_EXPIRES_IN_SECONDS,
  updateAge: SESSION_UPDATE_AGE_SECONDS,
  freshAge: SESSION_FRESH_AGE_SECONDS,
} as const;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Whether auth cookies must be `Secure`: when the app is served over HTTPS,
 * and in production unless it runs on a loopback address. A production
 * deployment on plain HTTP therefore gets cookies the browser will not
 * store, so sign-in fails loudly instead of sending sessions in clear text.
 */
export function shouldUseSecureCookies({
  baseURL,
  nodeEnv,
}: {
  baseURL: string;
  nodeEnv: string | undefined;
}): boolean {
  const url = new URL(baseURL);
  if (url.protocol === "https:") return true;
  return nodeEnv === "production" && !LOOPBACK_HOSTS.has(url.hostname);
}

/** Better Auth's cookie-related `advanced` options. */
export function cookieOptions(input: {
  baseURL: string;
  nodeEnv: string | undefined;
}) {
  return {
    cookiePrefix: COOKIE_PREFIX,
    useSecureCookies: shouldUseSecureCookies(input),
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    },
  } as const;
}
