import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { parseCookies, parseSetCookieHeader } from "better-auth/cookies";
import type { multiSession } from "better-auth/plugins";
import {
  isBanActive,
  MAXIMUM_DEVICE_ACCOUNTS,
  SET_ACTIVE_SESSION_PATH,
} from "@/lib/device-accounts";

type MultiSessionOptions = NonNullable<Parameters<typeof multiSession>[0]>;

/**
 * Options for Better Auth's `multiSession` plugin: at most
 * `MAXIMUM_DEVICE_ACCOUNTS` accounts per browser. The plugin's cookies take
 * the session cookie's attributes (`HttpOnly`, `SameSite=Lax`, `Secure`
 * where the session cookie is). See `device-accounts.ts`.
 */
export function multiSessionPluginOptions() {
  return {
    maximumSessions: MAXIMUM_DEVICE_ACCOUNTS,
  } satisfies MultiSessionOptions;
}

/**
 * A Better Auth `before` hook for `/multi-session/set-active`: refuses to
 * switch to a banned account (403 `BANNED_USER`, the admin plugin's code).
 * Banning already deletes the user's sessions, so this covers a ban set
 * some other way (for example straight in the database). The token is
 * looked up only through this browser's own signed cookie, like the
 * plugin does; anything else is left for the plugin to refuse.
 */
export const refuseBannedAccountSwitch = createAuthMiddleware(async (ctx) => {
  const body = ctx.body as { sessionToken?: unknown } | undefined;
  if (typeof body?.sessionToken !== "string" || !body.sessionToken) return;

  const cookieName = multiSessionCookieName(
    ctx.context.authCookies.sessionToken.name,
    body.sessionToken,
  );
  const token = await ctx.getSignedCookie(cookieName, ctx.context.secret);
  if (!token) return;

  const found = await ctx.context.internalAdapter.findSession(token);
  if (!found) return;
  const user = found.user as {
    banned?: boolean | null;
    banExpires?: Date | null;
  };
  if (!isBanActive(user)) return;

  throw new APIError("FORBIDDEN", {
    code: "BANNED_USER",
    message: "You have been banned from this application",
  });
});

/** The name of the multi-session cookie for `sessionToken`. */
function multiSessionCookieName(
  sessionCookieName: string,
  sessionToken: string,
): string {
  return `${sessionCookieName}_multi-${sessionToken.toLowerCase()}`;
}

/**
 * A Better Auth `after` hook that keeps a sign-in without "remember me" out
 * of the account list. The `multiSession` plugin gives every account's
 * cookie the session cookie's 7-day lifetime, so such a session could be
 * switched back to after the browser was closed, which is what "don't
 * remember me" rules out. When a request sets a new session together with
 * the `dont_remember` cookie, this sets that session's multi-session cookie
 * to expire; the plugin sees it is already being set and leaves it. The
 * account stays signed in until the browser closes, like before, and the
 * other accounts are kept. Only a session the browser does not hold yet is
 * affected (the plugin's own test for a new account), so refreshing or
 * switching to an account already in the list never removes it.
 */
export const skipDontRememberSessions = createAuthMiddleware(async (ctx) => {
  const newSession = ctx.context.newSession;
  if (!newSession) return;
  const setCookie = ctx.context.responseHeaders?.get("set-cookie");
  if (!setCookie) return;
  const dontRemember = parseSetCookieHeader(setCookie).get(
    ctx.context.authCookies.dontRememberToken.name,
  );
  if (!dontRemember?.value) return;

  const { name, attributes } = ctx.context.authCookies.sessionToken;
  const cookieName = multiSessionCookieName(name, newSession.session.token);
  if (parseCookies(ctx.headers?.get("cookie") ?? "").has(cookieName)) return;
  ctx.setCookie(cookieName, "", { ...attributes, maxAge: 0 });
});

/**
 * A small app plugin with `refuseBannedAccountSwitch` and
 * `skipDontRememberSessions`. `createAuth` in `auth.ts` installs it right
 * before `multiSession`, so its `after` hook runs first.
 */
export function multiSessionGuardPlugin() {
  return {
    id: "gatehouse-multi-session-guard",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === SET_ACTIVE_SESSION_PATH,
          handler: refuseBannedAccountSwitch,
        },
      ],
      after: [{ matcher: () => true, handler: skipDontRememberSessions }],
    },
  } satisfies BetterAuthPlugin;
}
