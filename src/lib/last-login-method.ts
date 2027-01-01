import { defaultTranslator } from "@/lib/i18n/translator";
import { COOKIE_PREFIX } from "@/lib/session-policy";

/**
 * The "Last used" hint on `/sign-in` (pure, shared by client and server).
 *
 * Better Auth's `lastLoginMethod` plugin (options in
 * `last-login-method-plugin.ts`) writes the method of every successful
 * sign-in to a cookie, and only to the cookie: nothing is stored in the
 * database. `/sign-in` reads it with `authClient.getLastUsedLoginMethod()`
 * and marks the matching button or form, so a returning user does not create
 * a second account by picking another method.
 *
 * The cookie is not `HttpOnly`, because the page reads it in the browser.
 * It holds only a method name such as `github`, never a token, and its other
 * attributes come from the session cookie (`SameSite=Lax`, `Path=/`, and
 * `Secure` whenever the session cookie is; see `session-policy.ts`). Anyone
 * can edit it, so the page goes through `lastUsedSignInOption()`: a value
 * that is not one of `LAST_LOGIN_METHODS` shows nothing, and the value itself
 * is never rendered, only the fixed `LAST_USED_LABEL`.
 */

/** The cookie's name. It is not an auth cookie, so it has no `__Secure-` prefix. */
export const LAST_LOGIN_METHOD_COOKIE_NAME = `${COOKIE_PREFIX}.last_used_login_method`;

/** How long the browser remembers the method: 30 days, as Better Auth's default. */
export const LAST_LOGIN_METHOD_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/**
 * Every value the cookie can hold in this app: Better Auth's names for email
 * and password (sign-up counts too), GitHub, Google, a magic link, an
 * emailed code and a passkey, plus `username` from `resolveAppLoginMethod()`.
 */
export const LAST_LOGIN_METHODS = [
  "email",
  "username",
  "github",
  "google",
  "magic-link",
  "email-otp",
  "passkey",
] as const;

export type LastLoginMethod = (typeof LAST_LOGIN_METHODS)[number];

/** The parts of `/sign-in` that can carry the "Last used" label. */
export type SignInOption =
  "password" | "github" | "google" | "magic-link" | "email-otp" | "passkey";

/** The label shown next to the last used option. Fixed text, never the cookie value. */
export const LAST_USED_LABEL = defaultTranslator.t("signIn.lastUsed");

/** The endpoint Better Auth's own resolver does not know in this version. */
export const USERNAME_SIGN_IN_PATH = "/sign-in/username";

/** The cookie value as a known method, or `null` for a missing or unknown one. */
export function parseLastLoginMethod(value: unknown): LastLoginMethod | null {
  if (typeof value !== "string") return null;
  return (LAST_LOGIN_METHODS as readonly string[]).includes(value)
    ? (value as LastLoginMethod)
    : null;
}

/**
 * The option on `/sign-in` for a method. Email and username both sign in
 * through the one "Email or username" form.
 */
export function signInOptionFor(method: LastLoginMethod): SignInOption {
  switch (method) {
    case "email":
    case "username":
      return "password";
    case "github":
    case "google":
    case "magic-link":
    case "email-otp":
    case "passkey":
      return method;
  }
}

/** The option to mark for a raw cookie value, or `null` to show nothing. */
export function lastUsedSignInOption(value: unknown): SignInOption | null {
  const method = parseLastLoginMethod(value);
  return method ? signInOptionFor(method) : null;
}

/**
 * The app's addition to Better Auth's resolver (`customResolveMethod`):
 * `/sign-in/username` is `username`. `null` leaves every other path to
 * Better Auth (`/sign-in/email`, `/sign-up/email`, `/callback/:id`,
 * `/magic-link/verify`, `/sign-in/email-otp`, `/passkey/verify-authentication`,
 * ...).
 */
export function resolveAppLoginMethod(
  path: string | undefined,
): LastLoginMethod | null {
  return path === USERNAME_SIGN_IN_PATH ? "username" : null;
}
