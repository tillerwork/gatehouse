import type { lastLoginMethod } from "better-auth/plugins";
import {
  LAST_LOGIN_METHOD_COOKIE_NAME,
  LAST_LOGIN_METHOD_MAX_AGE_SECONDS,
  resolveAppLoginMethod,
} from "@/lib/last-login-method";

type LastLoginMethodOptions = NonNullable<
  Parameters<typeof lastLoginMethod>[0]
>;

/**
 * Options for Better Auth's `lastLoginMethod` plugin. After a request that
 * sets a session cookie on a sign-in path, it sets
 * `LAST_LOGIN_METHOD_COOKIE_NAME` to the method, with the session cookie's
 * attributes, `LAST_LOGIN_METHOD_MAX_AGE_SECONDS` and `HttpOnly` off.
 * `storeInDatabase` stays off: the hint lives in the browser only, so there
 * is no schema change. See `last-login-method.ts`.
 */
export function lastLoginMethodPluginOptions() {
  return {
    cookieName: LAST_LOGIN_METHOD_COOKIE_NAME,
    maxAge: LAST_LOGIN_METHOD_MAX_AGE_SECONDS,
    storeInDatabase: false,
    customResolveMethod: (ctx) => resolveAppLoginMethod(ctx.path),
  } satisfies LastLoginMethodOptions;
}
