import { DEFAULT_AUTH_REDIRECT, safeCallbackURL } from "@/lib/auth-validation";
import { isAddAccountSearch } from "@/lib/multi-session";

/**
 * Which routes need a signed-in user and which are only for signed-out
 * visitors, plus the redirect decision `src/proxy.ts` makes from them.
 *
 * Everything here is pure (no request objects, no Better Auth), so the rules
 * are easy to test and the proxy stays a thin wrapper.
 */

/** Where signed-out visitors are sent when they open a protected page. */
export const SIGN_IN_PATH = "/sign-in";

/**
 * Route prefixes that need a session; each also covers its subpaths.
 * `/invitations` is here so someone opening an invitation link while signed
 * out signs in (or signs up) first and then comes back to it. `/admin`
 * also needs the app `admin` role, which only the server checks
 * (`requireAdmin()` in `session.ts`). `/device` is where a user approves a
 * device sign-in code, so a signed-out visitor signs in first and comes
 * back with the code still filled in.
 */
export const PROTECTED_ROUTE_PREFIXES = [
  "/dashboard",
  "/settings",
  "/invitations",
  "/admin",
  "/device",
] as const;

/**
 * Pages that make no sense once signed in; signed-in users skip them.
 * `/two-factor` is the second sign-in step, which only runs while there is
 * no session yet (Better Auth holds it back until the code is checked).
 */
export const SIGNED_OUT_ONLY_PATHS = [
  "/sign-in",
  "/sign-up",
  "/two-factor",
] as const;

/**
 * The signed-out-only pages a signed-in user may open to add another
 * account (`?addAccount=1`, see `multi-session.ts`): signing in, and the
 * two-factor step that can follow it. Signing up is not one of them.
 */
export const ADD_ACCOUNT_PATHS = ["/sign-in", "/two-factor"] as const;

/** What the proxy should do with a request. */
export type RouteDecision =
  { action: "next" } | { action: "redirect"; location: string };

export type RouteRequest = {
  /** The request path, such as `/settings/security`. */
  pathname: string;
  /** The query string including its leading `?`, or `""`. */
  search: string;
  /** Whether the request carries a Better Auth session cookie. */
  hasSessionCookie: boolean;
};

/** True for `/dashboard` and `/dashboard/...`, but not `/dashboards`. */
export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** True for the sign-in, sign-up and two-factor pages (with or without a trailing `/`). */
export function isSignedOutOnlyPath(pathname: string): boolean {
  const path =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;
  return (SIGNED_OUT_ONLY_PATHS as readonly string[]).includes(path);
}

/** True for `/sign-in` or `/two-factor` with `addAccount=1` in the query. */
export function isAddingAccount(pathname: string, search: string): boolean {
  const path =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;
  return (
    (ADD_ACCOUNT_PATHS as readonly string[]).includes(path) &&
    isAddAccountSearch(search)
  );
}

/**
 * `/sign-in?callbackURL=<path>`, with `path` (and its query) encoded so it
 * comes back intact. Returns plain `/sign-in` when `path` is not a safe
 * relative path.
 */
export function signInRedirect(path: string): string {
  const callbackURL = safeCallbackURL(path, "");
  if (!callbackURL) return SIGN_IN_PATH;
  return `${SIGN_IN_PATH}?${new URLSearchParams({ callbackURL })}`;
}

/**
 * Decides where a request goes, from the presence of a session cookie only:
 *
 * - No session cookie on a protected route: redirect to
 *   `/sign-in?callbackURL=<path>` so the user comes back after signing in.
 * - Session cookie on `/sign-in`, `/sign-up` or `/two-factor`: redirect to
 *   the request's `callbackURL` if it is a safe relative path, otherwise
 *   `/dashboard`. An absolute or protocol-relative `callbackURL` never
 *   becomes the redirect target, so this cannot be used as an open redirect.
 *   `/sign-in` and `/two-factor` with `addAccount=1` continue instead, so a
 *   signed-in user can sign in to another account (`ADD_ACCOUNT_PATHS`).
 * - Anything else continues.
 *
 * This is optimistic: the cookie is not validated here, so a forged or
 * expired cookie gets past it. Protected pages, server actions and route
 * handlers must still verify the session on the server ([3.2]).
 */
export function decideRoute({
  pathname,
  search,
  hasSessionCookie,
}: RouteRequest): RouteDecision {
  if (!hasSessionCookie && isProtectedPath(pathname)) {
    return { action: "redirect", location: signInRedirect(pathname + search) };
  }

  if (
    hasSessionCookie &&
    isSignedOutOnlyPath(pathname) &&
    !isAddingAccount(pathname, search)
  ) {
    const callbackURL = new URLSearchParams(search).get("callbackURL");
    return {
      action: "redirect",
      location: safeCallbackURL(callbackURL, DEFAULT_AUTH_REDIRECT),
    };
  }

  return { action: "next" };
}
