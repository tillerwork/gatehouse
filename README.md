# Gatehouse

[![CI](https://github.com/tillerwork/gatehouse/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/tillerwork/gatehouse/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

A Next.js starter with a complete, tested auth setup built on [Better Auth](https://better-auth.com).

To deploy it with your own OAuth apps on Vercel and Neon, follow the
[setup guide](./docs/setup.md). For how the auth setup fits together, read
the [architecture overview](./docs/architecture.md). For step-by-step guides
to common changes (a protected page, a permission-checked server action, a
new Better Auth plugin), see the [recipes](./docs/recipes.md).

## Features

- Sign-in with GitHub and Google (OAuth), each switched on by its env vars
- Email and password sign-up with email verification and password reset
- Passwordless sign-in with a one-time email link (magic link) for existing
  accounts; links last 10 minutes and are off for accounts with two-factor
  authentication
- Passwordless sign-in with a 6-digit code sent by email ("Email me a code")
  for existing accounts; codes last 5 minutes, work once, allow 3 wrong tries,
  are stored hashed and are off for accounts with two-factor authentication
- Profile settings: edit your name and avatar, and change your email address
  (confirmed by a link to the new address)
- Username sign-in: pick a unique username in profile settings (stored lower
  case, reserved names refused) and sign in with it or your email in the same
  field; two-factor still applies
- Change your password from settings, signing out every other device by
  default
- New passwords found in known data breaches (Have I Been Pwned) are refused
  on sign-up, password reset and password change
- Two-factor authentication (TOTP) with backup codes
- Security activity log in security settings: your last 50 sign-ins (with
  the method), sign-outs, wrong two-factor codes, password, email and
  two-factor changes, ended sessions and linked accounts, with the time,
  device and IP address; no token, code or password is ever stored
- "Last used" label on the sign-in page for the method you signed in with
  last (email or username and password, GitHub, Google, sign-in link,
  emailed code or passkey), remembered in a cookie only, so you don't make a second account
- Several accounts in one browser (up to 3): add another from the user menu,
  switch between them, and sign out of one or all; only accounts signed in
  in this browser can be switched to
- Passkeys (WebAuthn): add, name and delete them in security settings, and
  sign in with one from the sign-in page; the device must check your
  fingerprint, face or PIN, and passkeys only work on the host name of
  `BETTER_AUTH_URL`
- API keys for scripts: create, list and delete them in settings (name,
  first characters, created and last used dates, expiry); the full key is
  shown once and stored hashed. Send one in the `x-api-key` header to call
  the app's API, for example `GET /api/me`; keys are limited to 60 requests a
  minute and never sign in to the auth API
- Access tokens for API clients and other services: signed-in users get a
  15-minute JWT from `/api/auth/token` and send it as `Authorization: Bearer`;
  other services check it against the public keys at `/api/auth/jwks`, and
  the app's own routes with `withAccessToken()` (for example
  `GET /api/jwt/me`)
- Sign-in from command-line tools and other devices without a browser
  (device authorization, RFC 8628): the tool shows a short code, you
  approve or deny it at `/device`, and the tool gets a session. Codes last
  10 minutes and work once, only allowed client ids may ask, and polling is
  rate limited
- Protected routes (`proxy.ts`) backed by server-side session checks
- Dashboard with profile and linked accounts; link and unlink GitHub and
  Google from settings
- Active sessions page with revoke, and account deletion with confirmation
- Organizations: create, switch, invite by email, accept and decline, and
  leave (the only owner has to hand ownership over first); owners and admins
  see pending invitations (with who sent them and when they expire) and can
  cancel them, and can rename an organization and change its slug (with a
  warning that old links stop working); owners can delete an organization
  after typing its slug
- Teams inside an organization: owners and admins create, rename and delete
  teams and choose who is in them; members see the teams they are in
- Organization roles (owner, admin, member) with an access-control helper
- Admin page to list, search, ban and unban users, and to see a user's
  sessions and sign them out everywhere without banning them
- Rate limiting on every auth endpoint, secure session cookies and trusted
  origins
- Pluggable mailer (console in development, captured in tests)
- Accessible auth forms: labelled fields with linked errors and autocomplete
  hints, focus moved to the first problem after a failed submit, and submit
  buttons marked busy while a request runs
- Auth pages in English and Spanish: sign-in, sign-up, password reset,
  email verification and the two-factor step, with their messages, follow
  the `locale` cookie (set by the language switch under the form), then the
  browser's `Accept-Language`, then English; emails stay in English
- Custom 404 and error pages with a way back home (and to the dashboard
  when signed in); the error page offers a retry and never shows error
  details
- Local Postgres with Docker Compose and a seed script
- Unit and integration tests against PGlite, and Playwright end-to-end
  tests (sign-up and sign-in smoke test, 404 page)

All of it was built from [ROADMAP.md](./ROADMAP.md), one issue and one pull
request per line.

## Stack

Next.js 16 · React 19 · TypeScript · Better Auth · Drizzle ORM · Postgres · Tailwind CSS 4 · Vitest

## Getting started

You need Node 22, pnpm 10 and Docker (for the local database).

```bash
pnpm install
cp .env.example .env.local   # set BETTER_AUTH_SECRET: openssl rand -base64 32
pnpm db:up                   # start Postgres in Docker
pnpm db:seed                 # apply the migrations and add demo data
pnpm dev
```

Open http://localhost:3000 and sign in with one of the demo users, both with
the password `gatehouse-demo-password`:

| Email                | What it is                                       |
| -------------------- | ------------------------------------------------ |
| `demo@example.com`   | Verified user, owner of the "Demo Organization"  |
| `member@example.com` | Verified user, member of the "Demo Organization" |

`docker-compose.yml` runs Postgres 17 with the user, password, database and
port from `DATABASE_URL` in `.env.example`, published on `127.0.0.1` only,
and keeps the data in the `gatehouse-postgres` volume. `pnpm db:seed` is safe
to run again: it adds only what is missing and never changes existing
users. Because the demo password is public, the seed refuses to run when
`NODE_ENV` is `production` and refuses a database that is not on your
machine unless you pass `--allow-remote` (`pnpm db:seed --allow-remote`).
To start over with an empty database, run `docker compose down -v`.

Using another Postgres (Neon, Supabase, your own)? Point `DATABASE_URL` at
it and run `pnpm db:migrate` instead of `pnpm db:up` and `pnpm db:seed`.

To turn on GitHub and Google sign-in, create the OAuth apps as described in
the [setup guide](./docs/setup.md#github-oauth-app) and set their client IDs
and secrets in `.env.local`.

## Deploying

[docs/setup.md](./docs/setup.md) covers deploying to Vercel with a Neon
database: every environment variable, creating the GitHub OAuth app and the
Google OAuth client, running migrations, and a production checklist (secure
cookies, trusted origins, rate-limit storage, a real mail provider).

Something not working? [docs/troubleshooting.md](./docs/troubleshooting.md)
has the symptom, cause and fix for the problems people hit most: invalid
environment variables, OAuth redirect URI mismatches, 403 and 429 answers,
missing emails and session cookies, unapplied migrations and sign-in links
for two-factor accounts.

## Scripts

| Command              | What it does                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------- |
| `pnpm dev`           | Start the dev server                                                                        |
| `pnpm build`         | Production build                                                                            |
| `pnpm lint`          | ESLint                                                                                      |
| `pnpm typecheck`     | TypeScript check                                                                            |
| `pnpm test`          | Unit and integration tests                                                                  |
| `pnpm test:coverage` | Unit and integration tests with a coverage report (`coverage/`); fails below the thresholds |
| `pnpm test:e2e`      | End-to-end smoke test (Playwright)                                                          |
| `pnpm format`        | Format with Prettier                                                                        |
| `pnpm db:up`         | Start the local Postgres in Docker                                                          |
| `pnpm db:seed`       | Apply migrations and add demo data                                                          |
| `pnpm db:migrate`    | Apply migrations to `DATABASE_URL`                                                          |
| `pnpm db:generate`   | Write a migration after a schema change                                                     |

## Rate limiting

Every `/api/auth/*` endpoint is rate limited per client IP, in every
environment, by Better Auth. Counters are stored in the `rate_limit` table
(run `pnpm db:migrate`), so all server instances share them. All limits live
in [`src/lib/rate-limit.ts`](./src/lib/rate-limit.ts):

| Endpoint                                       | Limit per IP                                   |
| ---------------------------------------------- | ---------------------------------------------- |
| `/sign-in/email`                               | 5 per minute                                   |
| `/sign-in/username`                            | 5 per minute                                   |
| `/sign-up/email`                               | 5 per 10 minutes                               |
| `/request-password-reset`                      | 3 per 10 minutes                               |
| `/send-verification-email`                     | 3 per 10 minutes                               |
| `/sign-in/magic-link`                          | 3 per 10 minutes                               |
| `/magic-link/verify` (opening a sign-in link)  | 5 per minute (the magic link plugin's rule)    |
| `/email-otp/send-verification-otp`             | 3 per 10 minutes                               |
| `/sign-in/email-otp` (entering a sign-in code) | 3 per minute                                   |
| `/change-email`                                | 3 per 10 minutes                               |
| `/change-password`                             | 3 per minute                                   |
| other `/sign-in/*` (OAuth)                     | 3 per 10 seconds (Better Auth's built-in rule) |
| everything else                                | 100 per minute                                 |

Over a limit the API answers `429 Too Many Requests` with an `X-Retry-After`
header (seconds to wait), and the endpoint does not run, so no email is sent
and no password is checked. Only browser (HTTP) requests are counted, not
`auth.api` calls made on the server. The client IP is read from
`x-forwarded-for`; behind your own proxy, set
`advanced.ipAddress.trustedProxies` or `ipAddressHeaders` in
`src/lib/auth.ts` (see the
[Better Auth docs](https://www.better-auth.com/docs/concepts/rate-limit)).

## Breached passwords

Sign-up, password reset and password change refuse a new password that
appears in [Have I Been Pwned](https://haveibeenpwned.com/Passwords)'s list
of breached passwords, with 400 `PASSWORD_COMPROMISED` and a message that
asks for a different one (it never repeats the password). The lookup is
Better Auth's `isPasswordCompromised`, which uses the k-anonymity range API:
only the first 5 characters of the password's SHA-1 hash are sent, and the
answer is padded.

If the service cannot answer (an error, a network failure or no answer
within 3 seconds), the check fails open: the password is accepted and the
server logs one line with the reason, never the password. An outage at a
third party should not stop sign-ups or password resets. The rules live in
[`src/lib/breached-password.ts`](./src/lib/breached-password.ts), the hook in
[`src/lib/breached-password-plugin.ts`](./src/lib/breached-password-plugin.ts).

`BREACHED_PASSWORD_CHECK=false` turns the check off. The unit tests and the
end-to-end test set it so they never call the network; keep it on
everywhere else.

## Languages

The auth pages (`/sign-in`, `/sign-up`, `/forgot-password`,
`/reset-password`, `/verify-email`, `/two-factor`) and every message their
forms show come from a small dictionary in
[`src/lib/i18n/`](./src/lib/i18n/), with English as the default and Spanish
as the second language. No i18n library is involved.

- The language comes from the `locale` cookie when it names a supported
  language, otherwise from the best match in `Accept-Language` (quality
  values respected, `es-MX` counts as `es`), otherwise English.
- The language switch under each auth page sets the cookie (one year,
  `SameSite=Lax`, `Secure` over HTTPS) and re-renders the page.
- Better Auth's own error messages are English. English pages show them
  as-is; translated pages show the dictionary's text for known error codes
  and a generic message for the rest.
- Emails and the rest of the app are still English.

To add a language, add its code to `LOCALES` in
[`locales.ts`](./src/lib/i18n/locales.ts), a dictionary next to
[`messages/es.ts`](./src/lib/i18n/messages/es.ts) typed as `Messages`, and an
entry in `MESSAGES` in [`translator.ts`](./src/lib/i18n/translator.ts). The
tests fail until it has every English key with the same placeholders.

## Sessions and cookies

The settings live in [`src/lib/session-policy.ts`](./src/lib/session-policy.ts)
and are set explicitly instead of relying on Better Auth's defaults.

| Setting          | Value                                                                                   |
| ---------------- | --------------------------------------------------------------------------------------- |
| Session lifetime | 7 days from the last refresh; an unused session ends after 7 days                       |
| Refresh          | Using a session more than 1 day old extends it to 7 days from now                       |
| Fresh session    | 1 day after sign-in; older sessions must sign in again for sensitive actions            |
| Cookie names     | `gatehouse.session_token`, `gatehouse.dont_remember`, ...                               |
| Attributes       | `HttpOnly`, `SameSite=Lax`, `Path=/` on every auth cookie                               |
| `Secure`         | When `BETTER_AUTH_URL` is HTTPS, and in production unless it runs on a loopback address |

`Secure` cookies are also named with the `__Secure-` prefix
(`__Secure-gatehouse.session_token`), which browsers only accept over HTTPS.
A production build on `http://localhost` (`pnpm build && pnpm start`) keeps
plain cookies so it still works locally.

### Trusted origins

The auth API accepts cookie-carrying requests, cross-site sign-ins, and
callback or redirect URLs only from trusted origins: the origin of
`BETTER_AUTH_URL`, plus any listed in `BETTER_AUTH_TRUSTED_ORIGINS`
(comma-separated, scheme and host only, e.g.
`https://admin.example.com,https://www.example.com`). Anything else gets
`403 Forbidden` and the endpoint does not run. `src/lib/env.ts` refuses to
start with an entry that is not a plain origin (a path, a wildcard, another
scheme), so a typo cannot trust the wrong site. Do not list `localhost` in
production.

## Signing in from a command-line tool

A tool that cannot open a browser signs its user in with the device flow
([RFC 8628](https://datatracker.ietf.org/doc/html/rfc8628)). Only the
client ids in `DEVICE_CLIENTS` in
[`src/lib/device-authorization.ts`](./src/lib/device-authorization.ts) are
accepted (`gatehouse-cli` to start with; add your own there).

```bash
# 1. Ask for a code. Show the user `user_code` and `verification_uri`.
curl -X POST https://your-app.example.com/api/auth/device/code \
  -H 'content-type: application/json' -d '{"client_id":"gatehouse-cli"}'
# => {"device_code":"...","user_code":"ABCDEFGH",
#     "verification_uri":"https://your-app.example.com/device",
#     "verification_uri_complete":"...?user_code=ABCDEFGH",
#     "expires_in":600,"interval":5}

# 2. Every `interval` seconds, until the answer is not authorization_pending:
curl -X POST https://your-app.example.com/api/auth/device/token \
  -H 'content-type: application/json' \
  -d '{"grant_type":"urn:ietf:params:oauth:grant-type:device_code",
       "device_code":"...","client_id":"gatehouse-cli"}'
# => {"access_token":"<session token>","token_type":"Bearer","expires_in":...}
```

The user opens `/device`, signs in if needed, enters the code, checks which
tool asked and approves or denies it. While they have not, polling answers
400 `authorization_pending`; polling sooner than `interval` answers
`slow_down`, a denied code `access_denied`, an expired one `expired_token`,
and a code that was already used `invalid_grant`. Codes last 10 minutes
and work once. A banned user's approval gives no session.

The `access_token` is a Better Auth session token for that user. Keep it
like a password. This app has no bearer plugin, so the token is not
accepted in an `Authorization` header on the auth API; use it with your
own route handlers, or exchange the session for an access token
([below](#calling-the-api-with-a-token)).

## Calling the API with a token

A signed-in user can get a short-lived access token (a JWT) and send it to
the app's API routes or to another service:

```ts
const { data } = await authClient.token(); // GET /api/auth/token
await fetch("/api/jwt/me", {
  headers: { Authorization: `Bearer ${data?.token}` },
});
```

Tokens last 15 minutes, are signed with an Ed25519 key, and carry the
user's id (`sub`), name and email; the issuer (`iss`) and audience (`aud`)
are the origin of `BETTER_AUTH_URL`. Ask for a new one when it runs out.
A token is not a session: it never signs anyone in to the auth API.

In this app, wrap a route handler with `withAccessToken()` from
[`src/lib/access-token-session.ts`](./src/lib/access-token-session.ts). It
answers 401 for a missing, expired, changed or foreign token, and for a
token whose user was banned or deleted since it was issued.

Another service checks tokens against the public keys at
`/api/auth/jwks`, for example with [`jose`](https://github.com/panva/jose):

```ts
import { createRemoteJWKSet, jwtVerify } from "jose";

const jwks = createRemoteJWKSet(
  new URL("https://your-app.example.com/api/auth/jwks"),
);
const { payload } = await jwtVerify(token, jwks, {
  issuer: "https://your-app.example.com",
  audience: "https://your-app.example.com",
  algorithms: ["EdDSA"],
});
```

Keys are made on first use and kept in the `jwks` table, the private key
encrypted with `BETTER_AUTH_SECRET` (changing the secret means deleting the
rows so new keys are made). The settings live in
[`src/lib/access-tokens.ts`](./src/lib/access-tokens.ts) and
[`src/lib/jwt-plugin.ts`](./src/lib/jwt-plugin.ts).

## Admin area

Users whose app role is `admin` can open `/admin`: every user, newest first,
searchable by email or name, with a Ban button (a required reason and a
length of 1, 7 or 30 days, or until unbanned) and an Unban button. Banning
signs the user out everywhere and stops them from signing in until the ban
is lifted or expires. Anyone else who opens `/admin` gets a 404.

The app role (`user.role`) is separate from organization roles: owning an
organization does not make someone an admin. New users get the `user` role,
and nobody can give themselves or anyone else `admin` from the app. Make
the first admin directly in the database, after they have signed up:

```sql
UPDATE "user" SET role = 'admin' WHERE email = 'you@example.com';
```

Admins can only list, ban and unban users. Impersonation is turned off, and
so are creating, deleting and editing users or changing roles. The roles
live in [`src/lib/admin.ts`](./src/lib/admin.ts).

## End-to-end test

`pnpm test:e2e` runs the Playwright tests (`e2e/`) in Chromium against a
production build. The smoke test signs up with email and password, opens the
verification link, signs in, checks the dashboard and signs out; another test
checks that an unknown URL gets the app's 404 page. They need the
database from `.env.local`, migrated:

```bash
pnpm db:up && pnpm db:migrate
pnpm exec playwright install chromium   # once
pnpm test:e2e                           # runs pnpm build, then pnpm start
```

The server it starts uses the memory mailer, so no email is sent, and turns
on the test-only `GET /api/test/mail?to=<email>` endpoint (`E2E_TEST_ENDPOINTS=true`)
that returns the latest captured email for an address. Without both
`E2E_TEST_ENDPOINTS=true` and `MAIL_PROVIDER=memory` that endpoint answers
404, so it never shows mail in a real deployment. Port 3000 must be free; a
running `pnpm dev` is not reused. CI runs the same test after the build,
with a Postgres service container.

## Contributing

See [CLAUDE.md](./CLAUDE.md) for the conventions (branches, commits, tests, PRs)
and the [architecture overview](./docs/architecture.md) for how the code fits
together.

CI runs everything in one check named `CI` and caches three things between
runs: the pnpm store (keyed on `package.json` and `pnpm-workspace.yaml`, since
there is no lockfile), Playwright's browser download (keyed on the installed
Playwright version; system dependencies are still installed on a hit) and
`.next/cache` (keyed on the dependency files and the sources). A stale cache
never breaks a run, because each key changes with what it depends on;
`src/lib/ci-workflow.test.ts` fails if the check name changes or a step goes
missing.

## License

MIT
