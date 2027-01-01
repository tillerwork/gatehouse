# Architecture

How the auth setup fits together, for a new contributor who wants the map
before reading the code. For the rules (commits, tests, where code goes) see
[CLAUDE.md](../CLAUDE.md); for configuring and deploying the app see the
[setup guide](./setup.md). To make a common change (a protected page, a
permission-checked action, a new Better Auth plugin), follow the
[recipes](./recipes.md).

## The pieces

| Piece          | Where                                                                         | What it does                                                                                         |
| -------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Proxy          | [`src/proxy.ts`](../src/proxy.ts)                                             | Optimistic redirects from the presence of a session cookie (Next.js 16's replacement for middleware) |
| Auth route     | [`src/app/api/auth/[...all]/route.ts`](../src/app/api/auth/[...all]/route.ts) | Serves every Better Auth endpoint under `/api/auth`                                                  |
| Auth server    | [`src/lib/auth.ts`](../src/lib/auth.ts)                                       | The one Better Auth instance: options, plugins, emails                                               |
| Auth client    | [`src/lib/auth-client.ts`](../src/lib/auth-client.ts)                         | The one Better Auth client, for client components                                                    |
| Session checks | [`src/lib/session.ts`](../src/lib/session.ts)                                 | `getSession()` and the guards server code uses; nothing else imports Better Auth on the server       |
| Database       | [`src/lib/db/`](../src/lib/db/index.ts)                                       | Drizzle over Postgres: client, schema, migrations, seed                                              |
| Mailer         | [`src/lib/mail/`](../src/lib/mail/index.ts)                                   | One `send()` for every auth email; the provider is picked by `MAIL_PROVIDER`                         |
| Config         | [`src/lib/env.ts`](../src/lib/env.ts)                                         | Reads and validates every environment variable once, at startup                                      |

Everything else in `src/lib/` holds the rules of one flow (for example
`two-factor.ts`, `magic-link.ts`, `permissions.ts`). Most of those files are
pure, so the client and the server share them and tests cover them without a
database.

## Request flow

```mermaid
flowchart LR
  browser[Browser]
  proxy["src/proxy.ts<br/>cookie present?"]
  pages["Pages, layouts,<br/>server actions,<br/>route handlers"]
  session["src/lib/session.ts<br/>getSession()"]
  route["/api/auth/[...all]<br/>route.ts"]
  auth["Better Auth<br/>src/lib/auth.ts"]
  drizzle["Drizzle adapter"]
  pg[("Postgres")]
  mail["Mailer<br/>src/lib/mail"]

  browser -->|page request| proxy
  proxy -->|redirect| browser
  proxy --> pages
  pages --> session
  session -->|auth.api| auth
  browser -->|authClient fetch| route
  route --> auth
  auth --> drizzle
  drizzle --> pg
  auth -->|links and codes| mail
```

There are two ways in.

**Page requests.** A request for `/dashboard`, `/settings`, `/invitations`,
`/admin`, `/device`, `/sign-in`, `/sign-up` or `/two-factor` first meets
[`src/proxy.ts`](../src/proxy.ts). It asks only whether a Better Auth
session cookie is present (`getSessionCookie` with the app's `gatehouse.`
prefix) and lets [`src/lib/route-protection.ts`](../src/lib/route-protection.ts)
decide: signed-out visitors on a protected page go to
`/sign-in?callbackURL=<path>`, signed-in users skip the sign-in pages. The
cookie is not validated here, so a forged or expired one gets through. That
is fine, because the page itself checks the session for real (next section).

**Auth API calls.** Client components call `authClient` (sign in, sign up,
two-factor, passkeys, organizations, ...). Each call is a `fetch` to
`/api/auth/*` on the same origin, served by
[`src/app/api/auth/[...all]/route.ts`](../src/app/api/auth/[...all]/route.ts)
with `toNextJsHandler(auth)`. Inside Better Auth the rate limiter runs
first; the origin and CSRF checks and the `before` hooks of the app and its
plugins then guard the endpoint, and `after` hooks run once it answers. The
endpoint reads and writes the database through the Drizzle adapter, and
sends any email through the mailer. The proxy does not run for `/api/auth`.

## Where sessions are checked

Better Auth stores sessions in the `session` table and hands the browser a
signed, `HttpOnly` cookie. The lifetime and cookie settings live in
[`src/lib/session-policy.ts`](../src/lib/session-policy.ts).

| Check               | Where                                                                                                                                                                     | Validates the session?                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Optimistic redirect | [`src/proxy.ts`](../src/proxy.ts)                                                                                                                                         | No, only that a cookie exists                    |
| Pages and layouts   | `requireSession()` in [`src/lib/session.ts`](../src/lib/session.ts), or `RequireSession` in [`src/components/require-session.tsx`](../src/components/require-session.tsx) | Yes; redirects to `/sign-in`                     |
| Server actions      | `requireActionSession()` in `session.ts`                                                                                                                                  | Yes; throws `UnauthorizedError`                  |
| Route handlers      | `withSession(handler)` in `session.ts`                                                                                                                                    | Yes; answers 401                                 |
| API key routes      | `withApiKey(handler)` in [`src/lib/api-key-session.ts`](../src/lib/api-key-session.ts) (`x-api-key` header, not the cookie)                                               | The key, not a session; answers 401 or 429       |
| Access token routes | `withAccessToken(handler)` in [`src/lib/access-token-session.ts`](../src/lib/access-token-session.ts) (`Authorization: Bearer`, not the cookie)                           | The token's signature and claims; answers 401    |
| Admin pages         | `requireAdmin()` in `session.ts`, `RequireAdmin` in [`src/components/require-admin.tsx`](../src/components/require-admin.tsx)                                             | Yes, plus the app `admin` role; others get a 404 |
| Auth API            | Better Auth itself, on every `/api/auth/*` endpoint that needs it                                                                                                         | Yes                                              |

All of these come down to `getSession()`, which calls
`auth.api.getSession()` with the request headers, so Better Auth looks the
session up in the database every time. It is wrapped in React `cache`, so
one render asks once.

Call the check in every protected page as well as in its layout: layouts do
not re-render on client-side navigation. Server actions that change an
organization or a user also check a permission (`hasPermission()`,
`hasAdminPermission()`) before they act, and Better Auth checks it again.

## Plugins

Plugins are listed in `createAuth()` in [`src/lib/auth.ts`](../src/lib/auth.ts).
Each one gets its options from a file of its own, so `auth.ts` stays a list.

| Plugin                         | Why it is here                                                                                                                                | Options and rules                                                                                                                                                       |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `twoFactor`                    | Optional TOTP codes with backup codes, asked for after the password                                                                           | [`src/lib/two-factor.ts`](../src/lib/two-factor.ts)                                                                                                                     |
| `organization`                 | Organizations, members, roles, teams and email invitations; the active organization lives on the session                                      | [`src/lib/organization-plugin.ts`](../src/lib/organization-plugin.ts), [`src/lib/permissions.ts`](../src/lib/permissions.ts), [`src/lib/teams.ts`](../src/lib/teams.ts) |
| `magicLink`                    | Passwordless sign-in by emailed link, for existing accounts only                                                                              | [`src/lib/magic-link-plugin.ts`](../src/lib/magic-link-plugin.ts)                                                                                                       |
| `magicLinkGuardPlugin` (app)   | Checks again when a link is opened, so a link never skips two-factor or a ban; must stay before `admin`                                       | [`src/lib/magic-link-plugin.ts`](../src/lib/magic-link-plugin.ts)                                                                                                       |
| `emailOTP`                     | Passwordless sign-in with a 6-digit emailed code, for existing accounts only; only sign-in codes are on                                       | [`src/lib/email-otp-plugin.ts`](../src/lib/email-otp-plugin.ts), [`src/lib/email-otp.ts`](../src/lib/email-otp.ts)                                                      |
| `emailOtpGuardPlugin` (app)    | Refuses other code types and a code for a two-factor account, so a code never skips two-factor; must stay before `admin`                      | [`src/lib/email-otp-plugin.ts`](../src/lib/email-otp-plugin.ts)                                                                                                         |
| `passkey`                      | WebAuthn sign-in, with the relying party pinned to `BETTER_AUTH_URL`                                                                          | [`src/lib/passkey-plugin.ts`](../src/lib/passkey-plugin.ts)                                                                                                             |
| `passkeyGuardPlugin` (app)     | Holds passkey names to 1 to 64 characters                                                                                                     | [`src/lib/passkey-plugin.ts`](../src/lib/passkey-plugin.ts)                                                                                                             |
| `usernameGuardPlugin` (app)    | Explains a bad username, refuses usernames on sign-up and answers a malformed one at sign-in like an unknown one; must stay before `username` | [`src/lib/username-plugin.ts`](../src/lib/username-plugin.ts)                                                                                                           |
| `username`                     | Sign-in with a unique, lower-case username and password; `/is-username-available` is disabled                                                 | [`src/lib/username-plugin.ts`](../src/lib/username-plugin.ts), [`src/lib/username.ts`](../src/lib/username.ts)                                                          |
| `admin`                        | App-level admins who list, ban and unban users and sign them out everywhere at `/admin`; impersonation is off                                 | [`src/lib/admin-plugin.ts`](../src/lib/admin-plugin.ts), [`src/lib/admin.ts`](../src/lib/admin.ts)                                                                      |
| `apiKeyGuardPlugin` (app)      | Holds API key names to the rules, refuses custom prefixes and deletes a deleted user's keys; must stay before `apiKey`                        | [`src/lib/api-key-plugin.ts`](../src/lib/api-key-plugin.ts)                                                                                                             |
| `apiKey`                       | API keys for scripts (`x-api-key`), stored hashed and shown once; never a session on the auth API; routes check them with `withApiKey()`      | [`src/lib/api-key-plugin.ts`](../src/lib/api-key-plugin.ts), [`src/lib/api-keys.ts`](../src/lib/api-keys.ts)                                                            |
| `jwt`                          | Short-lived access tokens (JWTs) from `/token` for API clients and other services, checked with the public keys at `/jwks`; never a session   | [`src/lib/jwt-plugin.ts`](../src/lib/jwt-plugin.ts), [`src/lib/access-tokens.ts`](../src/lib/access-tokens.ts)                                                          |
| `deviceAuthorization`          | Sign-in for command-line tools (RFC 8628): the user approves a short code at `/device`; allowed client ids only, one-use codes                | [`src/lib/device-authorization-plugin.ts`](../src/lib/device-authorization-plugin.ts), [`src/lib/device-authorization.ts`](../src/lib/device-authorization.ts)          |
| `breachedPasswordPlugin` (app) | Refuses new passwords found in Have I Been Pwned; fails open                                                                                  | [`src/lib/breached-password-plugin.ts`](../src/lib/breached-password-plugin.ts)                                                                                         |
| `profilePlugin` (app)          | Enforces the profile rules (name length, `https:` avatar) on `/update-user`, whoever sends it                                                 | [`src/lib/profile-plugin.ts`](../src/lib/profile-plugin.ts)                                                                                                             |
| `securityLogPlugin` (app)      | Records sign-ins and security changes in `security_event` and serves the user's last 50 at `/security-events`; never fails a request          | [`src/lib/security-log-plugin.ts`](../src/lib/security-log-plugin.ts), [`src/lib/security-log.ts`](../src/lib/security-log.ts)                                          |
| `lastLoginMethod`              | Remembers the last sign-in method in a cookie (not the database) so `/sign-in` can mark it "Last used"                                        | [`src/lib/last-login-method-plugin.ts`](../src/lib/last-login-method-plugin.ts), [`src/lib/last-login-method.ts`](../src/lib/last-login-method.ts)                      |
| `multiSession`                 | Up to 3 accounts signed in in one browser; the user menu switches through server actions, so tokens stay on the server                        | [`src/lib/multi-session.ts`](../src/lib/multi-session.ts), [`src/app/actions/accounts.ts`](../src/app/actions/accounts.ts)                                              |
| `nextCookies`                  | Lets server actions set auth cookies; must stay last                                                                                          | Better Auth's own                                                                                                                                                       |

"(app)" marks small plugins written in this repo: each is a Better Auth
plugin with a `before` hook that enforces a rule on the server, so a request
that skips the UI gets the same answer. `securityLogPlugin` is the
exception: it only watches (its `before` hooks note who sends the request,
its `after` hook writes what the request did once it has finished) and adds
its own table and a read-only endpoint. One more app rule is a plain
`hooks.before` in `authOptions`: [`src/lib/delete-account-guard.ts`](../src/lib/delete-account-guard.ts)
makes the password required to delete an account that has one.

The client mirrors the server: [`src/lib/auth-client.ts`](../src/lib/auth-client.ts)
adds the client half of `twoFactor`, `magicLink`, `emailOTP`, `passkey`, `username`, `apiKey`, `jwt`, `deviceAuthorization`,
`organization`, `admin`, `lastLoginMethod` and `multiSession`, with the same roles from `permissions.ts` and `admin.ts`.

Better Auth's docs for each: [2FA](https://better-auth.com/docs/plugins/2fa),
[organization](https://better-auth.com/docs/plugins/organization),
[magic link](https://better-auth.com/docs/plugins/magic-link),
[email OTP](https://better-auth.com/docs/plugins/email-otp),
[API key](https://better-auth.com/docs/plugins/api-key),
[JWT](https://better-auth.com/docs/plugins/jwt),
[device authorization](https://better-auth.com/docs/plugins/device-authorization),
[passkey](https://better-auth.com/docs/plugins/passkey),
[username](https://better-auth.com/docs/plugins/username),
[admin](https://better-auth.com/docs/plugins/admin) and
[hooks](https://better-auth.com/docs/concepts/hooks).

## The database

[`src/lib/db/index.ts`](../src/lib/db/index.ts) builds the app's Drizzle
client from `DATABASE_URL` with the `postgres` driver; it connects lazily, so
`next build` opens no connection. `auth.ts` hands it to Better Auth with
`drizzleAdapter(db, { provider: "pg", schema })`.

- Tables: [`src/lib/db/schema/auth.ts`](../src/lib/db/schema/auth.ts) is
  generated by the Better Auth CLI from the plugins in use (`user`,
  `session`, `account`, `verification`, `two_factor`, `organization`,
  `member`, `invitation`, `passkey`, `device_code`, `rate_limit`). Never edit it by hand.
- Migrations: [`src/lib/db/migrations/`](../src/lib/db/migrations/0000_better_auth.sql)
  are generated with `pnpm db:generate` and applied with `pnpm db:migrate`
  (config in [`drizzle.config.ts`](../drizzle.config.ts)).
- Demo data: [`src/lib/db/seed.ts`](../src/lib/db/seed.ts), run by
  [`scripts/db-seed.ts`](../scripts/db-seed.ts) as `pnpm db:seed`.
- Local Postgres: [`docker-compose.yml`](../docker-compose.yml) (`pnpm db:up`).

## The mailer

Every auth email goes through one interface, `Mailer` in
[`src/lib/mail/types.ts`](../src/lib/mail/types.ts): a single
`send({ to, subject, text, html })`.

- [`src/lib/mail/index.ts`](../src/lib/mail/index.ts) picks the
  implementation from `MAIL_PROVIDER`: `console`
  ([`console.ts`](../src/lib/mail/console.ts), the default; prints mail to the
  server log, only the recipient and subject in production) or `memory`
  ([`memory.ts`](../src/lib/mail/memory.ts); keeps mail in an array for
  tests). A real provider is one more `case` there; the
  [setup guide](./setup.md#send-real-email) shows how.
- [`src/lib/mail/templates.ts`](../src/lib/mail/templates.ts) builds the
  subject, text and HTML of each email (verification, password reset, change
  email, invitation, magic link, sign-in code).
- `auth.ts` sends them without awaiting (`sendInBackground`), so a slow
  provider cannot make a request for a real account measurably slower than
  one for an unknown address. Failures are logged without the body, which
  holds the token.
- `createAuth(db, { mailer })` takes another mailer; tests pass a memory
  mailer.

## Rate-limit storage

The limits live in [`src/lib/rate-limit.ts`](../src/lib/rate-limit.ts): a
default for every auth endpoint and stricter rules for sign-in, sign-up,
password reset, magic links, sign-in codes, passkey and username sign-in and the other endpoints
attackers aim at. `auth.ts` passes them to Better Auth with
`storage: "database"`, so the counters are rows in the `rate_limit` table
(migration [`0001_rate_limit.sql`](../src/lib/db/migrations/0001_rate_limit.sql)).
Every server instance and serverless invocation shares them, unlike Better
Auth's in-memory default. Limiting is on in every environment, counts HTTP
requests per client IP and path, and answers 429 with `X-Retry-After` when a
limit is hit. Calls through `auth.api` on the server are not counted. See the
README's [Rate limiting](../README.md#rate-limiting) section and Better Auth's
[rate limit docs](https://www.better-auth.com/docs/concepts/rate-limit).

## Tests

Tests live next to the code as `*.test.ts(x)` and run with Vitest
([`vitest.config.ts`](../vitest.config.ts)). Nothing calls the network: no
real OAuth provider, email service or Have I Been Pwned.

- **Database: PGlite.** `createTestDb()` in
  [`src/lib/db/test-utils.ts`](../src/lib/db/test-utils.ts) starts an
  in-process Postgres with `@electric-sql/pglite`, applies the real
  migrations and returns a Drizzle client. Each test file gets its own empty
  database.
- **Auth instance.** Tests build Better Auth with
  `createAuth(db, { mailer })` and send requests to `auth.handler(new
Request(...))`, so they go through the same rate limiter, checks and hooks
  as production. Page and action tests mock `@/lib/db` with a PGlite
  database and `next/headers` with the test's headers.
- **Email: memory mailer.** `createMemoryMailer()` from
  [`src/lib/mail/memory.ts`](../src/lib/mail/memory.ts) captures messages;
  `latest(to)` gives a test the link a flow just sent.
- **Signed-in users.** `createTestSession(db)` in
  [`src/lib/auth-test-utils.ts`](../src/lib/auth-test-utils.ts) saves a user
  and returns headers with a valid session cookie, through Better Auth's
  `testUtils` plugin (test-only, never in the app instance).
- **Other test-only helpers.** [`src/lib/test-client-ip.ts`](../src/lib/test-client-ip.ts)
  gives each request its own client IP so the rate limiter stays out of
  unrelated tests; [`src/lib/totp-test-utils.ts`](../src/lib/totp-test-utils.ts)
  computes TOTP codes; [`src/lib/passkey-test-utils.ts`](../src/lib/passkey-test-utils.ts)
  is a software authenticator with a real P-256 key.
- **OAuth.** GitHub and Google tests stub `fetch` and check the redirect,
  callback URL and account handling with made-up provider answers (for
  example [`src/lib/auth.github.test.ts`](../src/lib/auth.github.test.ts)).
- **End to end: Playwright.** [`e2e/`](../e2e/sign-up-sign-in.spec.ts) runs
  against `next build` + `next start` and a real Postgres
  ([`playwright.config.ts`](../playwright.config.ts)), with
  `MAIL_PROVIDER=memory` and the test-only `GET /api/test/mail` endpoint
  ([`src/lib/test-mail-endpoint.ts`](../src/lib/test-mail-endpoint.ts)) to
  read the verification email.

CI ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) runs it all in
one job named `CI`: format, lint, typecheck, unit tests with coverage, build,
then the end-to-end test against a Postgres service container.
