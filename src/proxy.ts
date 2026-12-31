import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { decideRoute } from "@/lib/route-protection";
import { COOKIE_PREFIX } from "@/lib/session-policy";

/**
 * Optimistic route protection (Next.js 16 `proxy.ts`, formerly middleware).
 *
 * Signed-out visitors are sent from `/dashboard`, `/settings`,
 * `/invitations` and `/admin` to `/sign-in?callbackURL=<path>`, and
 * signed-in users skip `/sign-in`, `/sign-up` and `/two-factor` (unless
 * `?addAccount=1` asks to sign in to another account in this browser).
 * The rules live in `decideRoute` (`src/lib/route-protection.ts`).
 * `/admin` also needs the app `admin` role, which only the server checks.
 *
 * SECURITY: this check is optimistic. `getSessionCookie` only looks for a
 * Better Auth session cookie; it does not validate it, and anyone can set a
 * cookie by hand. It exists to skip a render and a database call for the
 * common signed-out case, not to keep anyone out. Every protected page,
 * server action and route handler must still verify the session on the
 * server with `getSession()` / `requireSession()` ([3.2]).
 */
export function proxy(request: NextRequest) {
  const decision = decideRoute({
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    hasSessionCookie:
      getSessionCookie(request, { cookiePrefix: COOKIE_PREFIX }) !== null,
  });

  if (decision.action === "redirect") {
    return NextResponse.redirect(new URL(decision.location, request.url));
  }
  return NextResponse.next();
}

export const config = {
  // Must be literals so Next.js can read them at build time; keep in sync
  // with PROTECTED_ROUTE_PREFIXES and SIGNED_OUT_ONLY_PATHS.
  matcher: [
    "/dashboard/:path*",
    "/settings/:path*",
    "/invitations/:path*",
    "/admin/:path*",
    "/sign-in",
    "/sign-up",
    "/two-factor",
  ],
};
