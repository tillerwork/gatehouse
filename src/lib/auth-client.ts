import { apiKeyClient } from "@better-auth/api-key/client";
import { passkeyClient } from "@better-auth/passkey/client";
import {
  adminClient,
  deviceAuthorizationClient,
  emailOTPClient,
  jwtClient,
  lastLoginMethodClient,
  magicLinkClient,
  multiSessionClient,
  organizationClient,
  twoFactorClient,
  usernameClient,
} from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { JWKS_PATH } from "@/lib/access-tokens";
import { adminAc, adminRoles } from "@/lib/admin";
import { LAST_LOGIN_METHOD_COOKIE_NAME } from "@/lib/last-login-method";
import { ac, roles } from "@/lib/permissions";

/**
 * The one Better Auth client, for client components (`useSession`,
 * `signIn`, `signOut`, `twoFactor`, ...). Server code uses `getSession()`
 * from `@/lib/session` instead.
 *
 * No `baseURL` is set: the auth API is served by this same app under
 * `/api/auth`, so the client calls the origin of the page it runs on.
 *
 * `twoFactorClient` adds `authClient.twoFactor.*`. It is given no redirect
 * option: the sign-in form sees `twoFactorRedirect` in the answer and moves
 * to `/two-factor` itself with the router, keeping the `callbackURL` (see
 * `twoFactorPageURL`), instead of a full page load.
 *
 * `organizationClient` adds `authClient.organization.*` and the
 * `useListOrganizations` hook. Setting the active organization refreshes
 * `useSession`, whose `session.activeOrganizationId` says which one is
 * active (see `organizations.ts`). It gets the same `ac` and `roles` as the
 * server (`permissions.ts`), so `checkRolePermission` agrees with it.
 *
 * `magicLinkClient` adds `authClient.signIn.magicLink`, which asks for an
 * emailed sign-in link (see `magic-link.ts`). The link itself is opened in
 * the browser, so the client never calls `magicLink.verify`.
 *
 * `emailOTPClient` adds `authClient.emailOtp.sendVerificationOtp`, which
 * asks for a sign-in code by email, and `authClient.signIn.emailOtp`, which
 * signs in with it (see `email-otp.ts`). Only `type: "sign-in"` is
 * accepted by the server; the plugin's other methods answer 404.
 *
 * `passkeyClient` adds `authClient.passkey.addPasskey` and
 * `authClient.signIn.passkey`, which run the browser's WebAuthn ceremony
 * and send the answer to the server (see `passkey.ts`), plus
 * `authClient.passkey.deletePasskey`. The settings page lists passkeys on
 * the server (`listPasskeys()` in `session.ts`).
 *
 * `usernameClient` adds `authClient.signIn.username`, which the sign-in form
 * uses when the "Email or username" field has no "@", and the `username`
 * field on the session user. It mirrors the server's `displayUsername:
 * false` (see `username-plugin.ts`). Usernames are set with
 * `authClient.updateUser({ username })`.
 *
 * `adminClient` adds `authClient.admin.*` and the `role` field on the
 * session user, with the same app roles as the server (`admin.ts`). The
 * admin page itself works through server actions; the client only reads
 * `user.role` to decide whether to show the "Admin" link.
 *
 * `lastLoginMethodClient` adds `authClient.getLastUsedLoginMethod()`, which
 * reads the method of the last sign-in from the cookie the server's
 * `lastLoginMethod` plugin sets (same `cookieName`). `/sign-in` passes the
 * value through `lastUsedSignInOption()` before using it (see
 * `last-login-method.ts`).
 *
 * `apiKeyClient` adds `authClient.apiKey.*`. `/settings/api-keys` creates
 * and deletes keys with it (`create` answers with the full key, once); the
 * page lists them on the server (`listApiKeys()` in `api-key-session.ts`).
 *
 * `jwtClient` adds `authClient.token()`, which asks `/token` for a
 * short-lived access token (a JWT) for the signed-in user, to send as
 * `Authorization: Bearer` to API routes or other services (see
 * `access-tokens.ts`). Its JWKS path matches the server's (`JWKS_PATH`).
 *
 * `deviceAuthorizationClient` adds `authClient.device()`, which looks a
 * user code up (and claims it for the signed-in user), and
 * `authClient.device.approve()` / `.deny()`, which the `/device` page calls
 * (see `device-authorization.ts`). Tools outside the browser call
 * `/device/code` and `/device/token` over HTTP instead.
 *
 * `multiSessionClient` adds `authClient.multiSession.*`. The app does not
 * use it: those calls carry session tokens, so the user menu lists,
 * switches and signs out of accounts through server actions instead (see
 * `multi-session.ts`). `authClient.signOut()` signs out of every account
 * in the browser.
 */
export const authClient = createAuthClient({
  plugins: [
    twoFactorClient(),
    magicLinkClient(),
    emailOTPClient(),
    passkeyClient(),
    usernameClient({ displayUsername: false }),
    organizationClient({ ac, roles, teams: { enabled: true } }),
    adminClient({ ac: adminAc, roles: adminRoles }),
    lastLoginMethodClient({ cookieName: LAST_LOGIN_METHOD_COOKIE_NAME }),
    multiSessionClient(),
    apiKeyClient(),
    jwtClient({ jwks: { jwksPath: JWKS_PATH } }),
    deviceAuthorizationClient(),
  ],
});
