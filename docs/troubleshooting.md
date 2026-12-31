# Troubleshooting

The problems people hit most often when they set up or run Gatehouse, each
with the symptom you see, the cause and the fix. For setting up from scratch,
read the [setup guide](./setup.md); for how the pieces fit together, the
[architecture overview](./architecture.md).

When something fails in the browser, look at the terminal running
`pnpm dev` (or `pnpm start`) first: the auth API answers with an error code,
such as `INVALID_ORIGIN`, and the server log usually says why.

## The app refuses to start: invalid environment variables

**Symptom.** `pnpm dev`, `pnpm build` or `pnpm start` stops with a message
like:

```text
Invalid environment variables:
  - BETTER_AUTH_SECRET: is required
Compare your .env.local with .env.example.
```

**Cause.** [`src/lib/env.ts`](../src/lib/env.ts) checks every variable when
server code loads (including during the build) and stops with the full list
of problems. Common ones:

- `.env.local` does not exist, so nothing is set. Next.js reads `.env.local`,
  not `.env.example`.
- `BETTER_AUTH_SECRET` is empty or shorter than 32 characters.
- `BETTER_AUTH_URL` is not an `http://` or `https://` URL.
- Only one of `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` (or
  `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`) is set. Set both or
  neither.
- `BETTER_AUTH_TRUSTED_ORIGINS` has an entry that is not a plain origin
  (a path, a wildcard or a trailing `/*`).
- `MAIL_PROVIDER`, `E2E_TEST_ENDPOINTS` or `BREACHED_PASSWORD_CHECK` has a
  value the schema does not allow.

Blank values count as unset, so a line copied from `.env.example` without a
value behaves like a missing variable.

**Fix.** Copy `.env.example` to `.env.local`, fill in the values the message
names (`openssl rand -base64 32` makes a secret), and start again. The
[variable table](./setup.md#environment-variables) in the setup guide says
what each one is. On Vercel, set them in the project's settings; the build
fails with the same message when one is missing there.

## GitHub or Google says the redirect URI does not match

**Symptom.** After "Continue with GitHub", GitHub shows "The redirect_uri is
not associated with this application". After "Continue with Google", Google
shows "Error 400: redirect_uri_mismatch".

**Cause.** Better Auth sends the provider the callback URL
`<BETTER_AUTH_URL>/api/auth/callback/github` (or
`<BETTER_AUTH_URL>/api/auth/callback/google`), and the
provider only accepts the exact URLs registered on the OAuth app. Any
difference fails: `http` against `https`, `localhost` against `127.0.0.1`, a
different port, a trailing slash, or a `BETTER_AUTH_URL` that still points
at another environment.

**Fix.** Make the registered URL and `BETTER_AUTH_URL` agree exactly:

- GitHub: the OAuth app's **Authorization callback URL** is
  `http://localhost:3000/api/auth/callback/github` locally, or
  `<BETTER_AUTH_URL>/api/auth/callback/github` in production. A GitHub OAuth
  app has one callback URL, so use one app per environment.
- Google: the OAuth client's **Authorized redirect URIs** include
  `http://localhost:3000/api/auth/callback/google` locally, or
  `<BETTER_AUTH_URL>/api/auth/callback/google` in production.

Then restart the server so it reads the new `BETTER_AUTH_URL`. See
[GitHub OAuth app](./setup.md#github-oauth-app) and
[Google OAuth client](./setup.md#google-oauth-client).

## 403 with `INVALID_ORIGIN` or `INVALID_CALLBACK_URL`

**Symptom.** Signing in or signing up does nothing, or shows a generic
error, and the browser's network tab shows a `403` from `/api/auth/...`
with the code `INVALID_ORIGIN`, `MISSING_OR_NULL_ORIGIN` or
`INVALID_CALLBACK_URL`.

**Cause.** The auth API only accepts cookie-carrying requests, and callback
or redirect URLs, from trusted origins: the origin of `BETTER_AUTH_URL` plus
those in `BETTER_AUTH_TRUSTED_ORIGINS`. The usual reasons for a 403:

- The app is open on a different origin than `BETTER_AUTH_URL`, such as
  `http://127.0.0.1:3000` while `BETTER_AUTH_URL` is `http://localhost:3000`,
  or port `3001` because `3000` was busy.
- A form or script on another site (or another local app) calls the auth
  API.
- A `callbackURL` or `redirectTo` points at a site that is not trusted.

**Fix.** Open the app at exactly the origin in `BETTER_AUTH_URL`, or change
`BETTER_AUTH_URL` to the one you use and restart. If another site you own
must call the API, add its origin (scheme and host only) to
`BETTER_AUTH_TRUSTED_ORIGINS`. Never add `localhost` there in production.
See [Trusted origins](../README.md#trusted-origins).

## 429 Too Many Requests while testing locally

**Symptom.** After a few tries, sign-in, sign-up, password reset or
"Email me a sign-in link" stops working, and the API answers `429` with an
`X-Retry-After` header.

**Cause.** Rate limits apply in every environment, including `pnpm dev`, and
are counted per client IP. Locally every request comes from the same
address, so trying a flow a few times hits the stricter limits quickly (for
example, 5 password sign-ins a minute or 3 sign-in links per 10 minutes).
The limits are in [`src/lib/rate-limit.ts`](../src/lib/rate-limit.ts) and
listed in [Rate limiting](../README.md#rate-limiting).

**Fix.** Wait the number of seconds in `X-Retry-After`. To start over at once
on your local database, delete the counters (they are kept in the
`rate_limit` table):

```sql
DELETE FROM rate_limit;
```

Do not raise or turn off the limits to work around this. Automated tests
that send many requests give each request its own IP with the test-only
[`src/lib/test-client-ip.ts`](../src/lib/test-client-ip.ts).

## Emails do not arrive in development

**Symptom.** After signing up, asking for a password reset, a sign-in link
or an invitation, nothing shows up in your inbox.

**Cause.** That is expected: `MAIL_PROVIDER` is `console` by default, and the
console mailer ([`src/lib/mail/console.ts`](../src/lib/mail/console.ts))
prints each message to the server's terminal instead of sending it. With
`NODE_ENV=production` (`pnpm start`, or a deployment) it prints only the
recipient and subject, never the body with its link. The auth flows also
send mail in the background, so the line can appear just after the
response.

**Fix.** In development, look in the terminal running `pnpm dev` for a line
starting with `[mail] to=`, followed by the message text with the link. To
test a link from a production build, run `pnpm dev` instead. For real email,
add a provider as described in
[Send real email](./setup.md#send-real-email). Unknown addresses never get a
reset or sign-in email, by design, so check the address too.

## Signed in, but the session cookie is not set

**Symptom.** Sign-in seems to succeed, but you land back on `/sign-in`, or
the dashboard keeps asking you to sign in. The browser's developer tools
show no `gatehouse.session_token` (or `__Secure-gatehouse.session_token`)
cookie, or show it as blocked.

**Cause.** One of these:

- **Secure cookies over plain http.** Cookies are `Secure` and named with
  the `__Secure-` prefix when `BETTER_AUTH_URL` is `https://`, and in
  production unless the app runs on a loopback address. A browser only
  stores those over HTTPS, so a production build served over plain `http` on
  any other host (a LAN address, a container host name) cannot keep a
  session. This is deliberate: sessions never travel in clear text.
- **The wrong `BETTER_AUTH_URL`.** It says `https://` while the site is
  served over plain `http` on a host other than `localhost`, so the cookies
  are `Secure` and the browser drops them. If it names another host or port
  than the address bar instead, sign-in fails the origin check first (see
  the 403 section above).

**Fix.** Set `BETTER_AUTH_URL` to the exact origin you open in the browser
and restart the server. Serve production over HTTPS. To run a production
build locally, use `http://localhost:3000` (`pnpm build && pnpm start`),
which keeps plain cookies. The rules are in
[`src/lib/session-policy.ts`](../src/lib/session-policy.ts) and
[Sessions and cookies](../README.md#sessions-and-cookies).

## Migrations not applied

**Symptom.** Sign-up or sign-in answers `500`, and the server log shows a
Postgres error such as `relation "user" does not exist` or
`relation "rate_limit" does not exist`; or a page added by a recent change
fails while older ones work.

**Cause.** The database at `DATABASE_URL` is missing some or all of the
tables in [`src/lib/db/migrations`](../src/lib/db/migrations): it was never
migrated, a pull brought new migrations, or the command migrated a different
database than the app uses.

**Fix.** Apply the migrations to the same database the app uses:

```bash
pnpm db:up        # local Docker database, if you use it
pnpm db:migrate   # reads DATABASE_URL from .env.local, like the app
```

`pnpm db:seed` also applies the migrations before adding the demo users. In
production, migrate over the direct (unpooled) connection, as described in
[Run migrations from your machine](./setup.md#run-migrations-from-your-machine).
After changing the schema yourself, generate a migration with
`pnpm db:generate` first.

## Sign-in links refused for two-factor accounts

**Symptom.** "Email me a sign-in link" sends an email titled "Sign in to
Gatehouse with your password" instead of a link; or an older link sends you
to `/sign-in` with "This account uses two-factor authentication, so sign-in
links are turned off for it. Sign in with your password and code."

**Cause.** By design. A sign-in link only proves access to the inbox, so it
would skip the second factor. Accounts with two-factor authentication turned
on never get a link, and a link sent before two-factor was turned on is
refused when it is opened (error `TWO_FACTOR_REQUIRED`). The flow is in
[`src/lib/magic-link.ts`](../src/lib/magic-link.ts) and
[`src/lib/magic-link-plugin.ts`](../src/lib/magic-link-plugin.ts).

**Fix.** Sign in with the password and the code from the authenticator app
(or a backup code), or with a passkey, which counts as both factors. To use
sign-in links again, turn two-factor authentication off in
`/settings/security`. A link that says it "has expired or was already used"
is a different case: links work once and for 10 minutes, so ask for a new
one.
