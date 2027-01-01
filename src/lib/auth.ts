import "server-only";
import { apiKey } from "@better-auth/api-key";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { passkey } from "@better-auth/passkey";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import {
  admin,
  deviceAuthorization,
  emailOTP,
  jwt,
  lastLoginMethod,
  magicLink,
  multiSession,
  organization,
  twoFactor,
  username,
} from "better-auth/plugins";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import {
  adminPluginOptions,
  adminSessionsGuardPlugin,
} from "@/lib/admin-plugin";
import { apiKeyGuardPlugin, apiKeyPluginOptions } from "@/lib/api-key-plugin";
import {
  breachedPasswordPlugin,
  type BreachedPasswordOptions,
} from "@/lib/breached-password-plugin";
import { db } from "@/lib/db";
import * as schema from "@/lib/db/schema";
import {
  isChangeEmailToken,
  withChangeEmailCallback,
} from "@/lib/change-email";
import { requirePasswordToDeleteAccount } from "@/lib/delete-account-guard";
import { deviceAuthorizationPluginOptions } from "@/lib/device-authorization-plugin";
import {
  VERIFICATION_TOKEN_TTL_SECONDS,
  withVerifyEmailCallback,
} from "@/lib/email-verification";
import { EMAIL_OTP_DISABLED_PATHS } from "@/lib/email-otp";
import {
  emailOtpGuardPlugin,
  emailOtpPluginOptions,
} from "@/lib/email-otp-plugin";
import { env } from "@/lib/env";
import { jwtPluginOptions } from "@/lib/jwt-plugin";
import { lastLoginMethodPluginOptions } from "@/lib/last-login-method-plugin";
import {
  magicLinkGuardPlugin,
  magicLinkPluginOptions,
} from "@/lib/magic-link-plugin";
import { mailer as appMailer, type Mailer, type MailMessage } from "@/lib/mail";
import {
  changeEmailEmail,
  passwordResetEmail,
  verificationEmail,
} from "@/lib/mail/templates";
import { multiSessionPluginOptions } from "@/lib/multi-session";
import { organizationPluginOptions } from "@/lib/organization-plugin";
import { passkeyGuardPlugin, passkeyPluginOptions } from "@/lib/passkey-plugin";
import { passwordPolicy } from "@/lib/password-policy";
import { profilePlugin } from "@/lib/profile-plugin";
import {
  RESET_PASSWORD_TOKEN_TTL_SECONDS,
  withResetPasswordCallback,
} from "@/lib/password-reset";
import { rateLimitOptions } from "@/lib/rate-limit";
import { securityLogPlugin } from "@/lib/security-log-plugin";
import { cookieOptions, sessionOptions } from "@/lib/session-policy";
import { siteConfig } from "@/lib/site";
import { socialProvidersFrom } from "@/lib/social-providers";
import { twoFactorPluginOptions } from "@/lib/two-factor";
import {
  IS_USERNAME_AVAILABLE_PATH,
  usernameGuardPlugin,
  usernamePluginOptions,
} from "@/lib/username-plugin";

/**
 * Sends an email without awaiting it; a failure is logged with only the kind
 * of email and who or what it was about (never the body, which may hold a
 * token).
 */
function sendInBackground(
  mailer: Mailer,
  message: MailMessage,
  kind: string,
  about: string,
) {
  void mailer.send(message).catch((error: unknown) => {
    console.error(
      `[auth] failed to send the ${kind} email for ${about}:`,
      error instanceof Error ? error.message : error,
    );
  });
}

/**
 * Any Drizzle Postgres database with the app schema: the app's `postgres`
 * client in production, or a PGlite database from `createTestDb()` in tests.
 */
export type AuthDb = PgDatabase<PgQueryResultHKT, typeof schema>;

/** What an auth instance needs besides its database. Tests pass a memory mailer. */
export type AuthDeps = {
  /** Sends verification, password reset and invitation emails. Defaults to the app's mailer. */
  mailer?: Mailer;
  /**
   * Overrides for the breached-password check. Defaults to on or off from
   * `BREACHED_PASSWORD_CHECK`, with Have I Been Pwned as the lookup.
   */
  breachedPasswords?: Partial<BreachedPasswordOptions>;
};

/**
 * The options every Better Auth instance in this repo shares, minus plugins.
 * `createAuth` adds the app's plugins; the test-only instance in
 * `auth-test-utils.ts` adds Better Auth's `testUtils` instead, so sessions it
 * creates are valid for the app instance too.
 *
 * The secret and base URL come only from the validated `env`, so a missing or
 * short `BETTER_AUTH_SECRET` fails at startup instead of falling back to
 * Better Auth's built-in development secret.
 *
 * Email/password accounts are on, with the lengths from `passwordPolicy`.
 * Passwords are hashed with Better Auth's default (scrypt) and stored only on
 * the `credential` account row, never in plain text.
 *
 * Email/password users must verify their address before they can sign in
 * (`requireEmailVerification`). Sign-up sends the verification email through
 * `mailer`; sign-up then returns no session, and sign-in answers 403
 * `EMAIL_NOT_VERIFIED` until the link is opened. With verification required,
 * Better Auth also answers a sign-up for an existing email with the same
 * response as a new one, so sign-up does not reveal who has an account. The
 * link is valid for `VERIFICATION_TOKEN_TTL_SECONDS` and always returns the
 * user to `/verify-email` (see `withVerifyEmailCallback`).
 *
 * Password reset: `requestPasswordReset` answers the same for every email
 * and emails a link only when the account exists. The link is valid for
 * `RESET_PASSWORD_TOKEN_TTL_SECONDS`, always lands on `/reset-password` (see
 * `withResetPasswordCallback`) and works once: Better Auth deletes the token
 * as it saves the new password. `revokeSessionsOnPasswordReset` then signs
 * the user out everywhere, so a reset locks out whoever had the old password.
 * A user who only had OAuth gets a password this way, which is safe because
 * only the inbox owner can open the link.
 *
 * Emails are not awaited, as Better Auth's docs advise: awaiting a slow
 * provider would make a request for a real account measurably slower than
 * for an unknown or duplicate one. Failures are logged without the message
 * body (it holds the token). On serverless hosts that stop work after the
 * response, pass the platform's `waitUntil` as
 * `advanced.backgroundTasks.handler`.
 *
 * Social providers (GitHub, Google) are on only when their client id and
 * secret are both set in `env`; see `socialProvidersFrom`.
 *
 * Sessions last 7 days and are extended once a day while in use; auth
 * cookies are prefixed `gatehouse.`, `HttpOnly`, `SameSite=Lax`, and
 * `Secure` over HTTPS and in production. The values and the reasons live in
 * `session-policy.ts`.
 *
 * The origin check (callback URLs must be relative or on a trusted origin,
 * and cookie-carrying requests must come from one) and the CSRF check are
 * pinned on. Better Auth already enables them outside tests, but turns them
 * off when NODE_ENV is "test"; pinning them keeps a stray NODE_ENV from
 * disabling them and lets tests prove them. Trusted origins are the origin
 * of `BETTER_AUTH_URL` plus `BETTER_AUTH_TRUSTED_ORIGINS`, validated in
 * `env.ts`. (Better Auth also reads that variable from `process.env` itself;
 * since `env.ts` refuses to start with an invalid value, both lists agree.)
 *
 * Rate limiting is on in every environment, with counters in the database so
 * all server instances share them, and stricter limits for email sign-in,
 * sign-up, password reset requests and verification resends. The numbers
 * live in `rate-limit.ts`.
 *
 * Users can delete their account (`user.deleteUser`). Better Auth asks for
 * the password, or a fresh session from users who sign in with GitHub or
 * Google only; `requirePasswordToDeleteAccount` makes the password required
 * whenever the account has one. Deleting the user removes their sessions,
 * linked accounts and two-factor data and clears the session cookie. The
 * flow is described in `delete-account.ts`.
 *
 * Users can change their email (`user.changeEmail`). Better Auth emails a
 * link to the new address through `sendVerificationEmail` (told apart from
 * sign-up links by `isChangeEmailToken`), and the email changes only when
 * that link is opened; an address another account uses gets the same answer
 * and no email. The flow is described in `change-email.ts`.
 *
 * `/is-username-available` (from the `username` plugin) is disabled: it
 * would let anyone check usernames one by one without an account. The
 * profile form learns that a name is taken when it saves.
 *
 * The email OTP plugin's endpoints for verifying an email, resetting a
 * password and changing an email by code are disabled too
 * (`EMAIL_OTP_DISABLED_PATHS`): the app does those with links, and only
 * sign-in codes are on.
 */
export function authOptions(database: AuthDb, deps: AuthDeps = {}) {
  const mailer = deps.mailer ?? appMailer;

  return {
    appName: siteConfig.name,
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(database, { provider: "pg", schema }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: passwordPolicy.minLength,
      maxPasswordLength: passwordPolicy.maxLength,
      requireEmailVerification: true,
      resetPasswordTokenExpiresIn: RESET_PASSWORD_TOKEN_TTL_SECONDS,
      revokeSessionsOnPasswordReset: true,
      async sendResetPassword({ user, url }) {
        const message = passwordResetEmail({
          to: user.email,
          name: user.name,
          url: withResetPasswordCallback(url),
          appName: siteConfig.name,
          expiresInSeconds: RESET_PASSWORD_TOKEN_TTL_SECONDS,
        });
        sendInBackground(mailer, message, "password reset", `user ${user.id}`);
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      expiresIn: VERIFICATION_TOKEN_TTL_SECONDS,
      async sendVerificationEmail({ user, url, token }) {
        // Better Auth sends change-email links through this callback too,
        // with `user.email` already set to the new address.
        if (isChangeEmailToken(token)) {
          const message = changeEmailEmail({
            to: user.email,
            name: user.name,
            url: withChangeEmailCallback(url),
            appName: siteConfig.name,
            expiresInSeconds: VERIFICATION_TOKEN_TTL_SECONDS,
          });
          sendInBackground(mailer, message, "change email", `user ${user.id}`);
          return;
        }
        const message = verificationEmail({
          to: user.email,
          name: user.name,
          url: withVerifyEmailCallback(url),
          appName: siteConfig.name,
          expiresInSeconds: VERIFICATION_TOKEN_TTL_SECONDS,
        });
        sendInBackground(mailer, message, "verification", `user ${user.id}`);
      },
    },
    socialProviders: socialProvidersFrom(env),
    user: {
      deleteUser: { enabled: true },
      changeEmail: { enabled: true },
    },
    hooks: {
      before: requirePasswordToDeleteAccount,
    },
    rateLimit: rateLimitOptions,
    session: sessionOptions,
    trustedOrigins: env.BETTER_AUTH_TRUSTED_ORIGINS,
    disabledPaths: [IS_USERNAME_AVAILABLE_PATH, ...EMAIL_OTP_DISABLED_PATHS],
    advanced: {
      disableOriginCheck: false,
      disableCSRFCheck: false,
      ...cookieOptions({
        baseURL: env.BETTER_AUTH_URL,
        nodeEnv: process.env.NODE_ENV,
      }),
    },
  } satisfies BetterAuthOptions;
}

/**
 * Builds a Better Auth instance on top of the given database. The app uses
 * the single `auth` instance below; tests call this with a PGlite database.
 *
 * Plugins:
 * - `twoFactor`: optional TOTP two-factor authentication with backup codes.
 *   Users with it on must enter a code after their email and password; the
 *   flow and the options are described in `two-factor.ts`. Its endpoints
 *   (`/two-factor/*`) have Better Auth's built-in rate limit of 3 requests
 *   per 10 seconds per IP (see `rate-limit.ts`).
 * - `organization`: users create organizations and work in one at a time.
 *   The creator becomes the owner, slugs are unique, and the active
 *   organization is stored on the session (`activeOrganizationId`). The
 *   flow is described in `organizations.ts`, the options in
 *   `organization-plugin.ts`. Owners and admins invite people by email
 *   (sent through `mailer`, like the other auth emails); see
 *   `invitations.ts`.
 * - `magicLink`: passwordless sign-in by an emailed link, for existing
 *   accounts only. The answer is the same for every address; a link goes
 *   out only to accounts that may use one (not banned, no two-factor), works
 *   once for 10 minutes and is stored hashed. `magicLinkGuardPlugin` checks
 *   again when the link is opened, so it never skips the two-factor code or
 *   a ban. The flow is in `magic-link.ts`, the options in
 *   `magic-link-plugin.ts`; requests are limited to 3 per 10 minutes per IP
 *   (`rate-limit.ts`).
 * - `emailOTP`: passwordless sign-in with a 6-digit code sent by email,
 *   for existing accounts only. The answer is the same for every address;
 *   a code goes out only to accounts that may use one (not banned, no
 *   two-factor), works once for 5 minutes, allows 3 wrong tries and is
 *   stored hashed. Only sign-in codes are on. `emailOtpGuardPlugin` refuses
 *   other code types and checks again when a code is entered, so it never
 *   skips the two-factor code; the `admin` plugin refuses banned accounts.
 *   The flow is in `email-otp.ts`, the options in `email-otp-plugin.ts`;
 *   asking for a code is limited to 3 per 10 minutes per IP and entering
 *   one to 3 a minute (`rate-limit.ts`).
 * - `passkey`: users add passkeys (WebAuthn) on `/settings/security` and
 *   sign in with one from `/sign-in`. The relying party ID and origin come
 *   from `BETTER_AUTH_URL`, the authenticator must verify the user, and
 *   adding one needs a fresh session. `passkeyGuardPlugin` holds passkey
 *   names to 1 to 64 characters. The flow is in `passkey.ts`, the options
 *   in `passkey-plugin.ts`; sign-in answers are limited to 10 a minute per
 *   IP (`rate-limit.ts`). Banned accounts cannot sign in with one (the
 *   `admin` plugin refuses the session).
 * - `username`: users pick a unique username on `/settings/profile` and
 *   sign in with it and their password (`/sign-in/username`). Usernames
 *   are stored lower case and follow the rules in `username.ts`, reserved
 *   names included; `usernameGuardPlugin` (before it) explains a bad name,
 *   refuses usernames on sign-up and answers a malformed username at
 *   sign-in like an unknown one. Two-factor accounts still get the code
 *   step. Options in `username-plugin.ts`; sign-in is limited like email
 *   sign-in (`rate-limit.ts`).
 * - `admin`: app-level administrators (users whose `role` is `admin`) can
 *   list, search, ban and unban users from `/admin`. Banning ends the
 *   user's sessions and blocks sign-in until the ban is lifted or expires.
 *   Impersonation is off. Roles are in `admin.ts`, options in
 *   `admin-plugin.ts`.
 * - `apiKey` (`@better-auth/api-key`): users create API keys on
 *   `/settings/api-keys` and send one in the `x-api-key` header to call the
 *   app's API routes (`GET /api/me`) without a browser session. Keys are
 *   stored hashed, have a name and an optional expiry, and are shown only
 *   once. They never stand in for a session on the auth API
 *   (`enableSessionForAPIKeys` is off), and each key is limited to 60
 *   requests a minute. `apiKeyGuardPlugin` holds names to the rules in
 *   `api-keys.ts` and refuses custom prefixes. Options in
 *   `api-key-plugin.ts`; routes check keys with `withApiKey()` in
 *   `api-key-session.ts`.
 * - `jwt`: signed-in users get a short-lived access token (a JWT, 15
 *   minutes) from `/token` and send it as `Authorization: Bearer` to API
 *   routes or other services, which check it against the public keys at
 *   `/jwks`. Ed25519 keys, private keys encrypted at rest, issuer and
 *   audience the origin of `BETTER_AUTH_URL`, and only the user's id, name
 *   and email in the token. A token never stands in for a session on the
 *   auth API, and `/get-session` does not hand one out. Options in
 *   `jwt-plugin.ts`, rules in `access-tokens.ts`; routes check tokens with
 *   `withAccessToken()` in `access-token-session.ts`.
 * - `deviceAuthorization`: command-line tools and other devices without a
 *   browser sign in with a short code the user approves on `/device`
 *   (RFC 8628). Only the client ids in `DEVICE_CLIENTS` are accepted, codes
 *   last 10 minutes and work once, and tools poll at most every 5 seconds
 *   (`slow_down` otherwise). The tool gets a session token; a banned
 *   user's approval gives none. The flow is in `device-authorization.ts`,
 *   the options in `device-authorization-plugin.ts`; asking for codes and
 *   polling have limits in `rate-limit.ts`.
 * - `breachedPasswordPlugin`: new passwords (sign-up, reset, change) that
 *   appear in Have I Been Pwned are refused with 400 `PASSWORD_COMPROMISED`.
 *   Only a 5-character hash prefix leaves the server, and the check fails
 *   open (password accepted, one log line) when the service cannot answer.
 *   `BREACHED_PASSWORD_CHECK=false` turns it off for the tests. See
 *   `breached-password.ts`.
 * - `profilePlugin`: the app's own rules for `/update-user`, so a name is
 *   1 to 80 characters and an avatar URL is `https:`, whoever sends the
 *   request. The rules are in `profile.ts`, the hook in `profile-plugin.ts`.
 * - `securityLogPlugin`: records sign-ins, sign-outs, failed two-factor
 *   codes, password, email and two-factor changes, revoked sessions and
 *   linked accounts in the `security_event` table, and serves the user's
 *   last 50 at `/security-events` for `/settings/security`. Recording never
 *   fails a request, and no token, code or password is stored. See
 *   `security-log.ts` and `security-log-plugin.ts`.
 * - `lastLoginMethod`: after a successful sign-in, sets the
 *   `gatehouse.last_used_login_method` cookie to the method (`email`,
 *   `username`, `github`, `google`, `magic-link`, `email-otp` or `passkey`)
 *   so `/sign-in` can mark it "Last used". Cookie only, nothing in the
 *   database; not `HttpOnly` (the page reads it) but otherwise the session
 *   cookie's attributes. See `last-login-method.ts`.
 * - `multiSession`: up to 3 accounts stay signed in in one browser, each in
 *   its own signed `HttpOnly` cookie, and the user menu switches between
 *   them or signs out of one. Only sessions this browser holds can be
 *   switched to; signing out signs out of all of them. See
 *   `multi-session.ts`.
 * - `nextCookies`: lets server actions set auth cookies.
 */
export function createAuth(database: AuthDb, deps: AuthDeps = {}) {
  const mailer = deps.mailer ?? appMailer;
  return betterAuth({
    ...authOptions(database, deps),
    plugins: [
      twoFactor(twoFactorPluginOptions(siteConfig.name)),
      organization(
        organizationPluginOptions({
          baseURL: env.BETTER_AUTH_URL,
          appName: siteConfig.name,
          sendEmail: (message, kind, refId) =>
            sendInBackground(mailer, message, kind, `invitation ${refId}`),
        }),
      ),
      magicLink(
        magicLinkPluginOptions({
          baseURL: env.BETTER_AUTH_URL,
          appName: siteConfig.name,
          sendEmail: (message, kind, about) =>
            sendInBackground(mailer, message, kind, about),
        }),
      ),
      // Before `admin`, so a banned account's link gets a redirect, not a 403.
      magicLinkGuardPlugin(),
      emailOTP(
        emailOtpPluginOptions({
          baseURL: env.BETTER_AUTH_URL,
          appName: siteConfig.name,
          sendEmail: (message, kind, about) =>
            sendInBackground(mailer, message, kind, about),
        }),
      ),
      emailOtpGuardPlugin(),
      passkey(
        passkeyPluginOptions({
          baseURL: env.BETTER_AUTH_URL,
          appName: siteConfig.name,
        }),
      ),
      passkeyGuardPlugin(),
      // Before `username`, so its checks and answers come first.
      usernameGuardPlugin(),
      username(usernamePluginOptions()),
      admin(adminPluginOptions()),
      adminSessionsGuardPlugin(),
      apiKeyGuardPlugin(),
      apiKey(apiKeyPluginOptions()),
      jwt(jwtPluginOptions({ baseURL: env.BETTER_AUTH_URL })),
      deviceAuthorization(deviceAuthorizationPluginOptions()),
      breachedPasswordPlugin({
        enabled: env.BREACHED_PASSWORD_CHECK,
        ...deps.breachedPasswords,
      }),
      profilePlugin(),
      // After the other plugins, so it records each request's final result.
      securityLogPlugin(),
      // After the plugins that create or refuse sessions, so it only sees
      // a session cookie that is really being set.
      lastLoginMethod(lastLoginMethodPluginOptions()),
      multiSession(multiSessionPluginOptions),
      // Must stay the last plugin.
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

export const auth: Auth = createAuth(db);
