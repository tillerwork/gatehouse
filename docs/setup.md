# Setup guide

This guide takes Gatehouse from a fresh clone to a deployed app with working
sign-in: the environment variables, the GitHub and Google OAuth apps,
deploying on Vercel with a Neon database, and a checklist to go through
before real users sign up.

For running the app on your machine with the local Docker database, start
with [Getting started](../README.md#getting-started) in the README.
For how the auth pieces fit together (proxy, Better Auth, the database, the
mailer, the tests), read the [architecture overview](./architecture.md).
If something does not work, the [troubleshooting guide](./troubleshooting.md)
lists the common problems with their fixes.

## Environment variables

Every variable is read and checked by [`src/lib/env.ts`](../src/lib/env.ts)
when server code loads, so a missing or malformed value stops the app with a
message naming the variable. Blank values count as unset.
[`.env.example`](../.env.example) lists the same variables with comments;
copy it to `.env.local` for local work. In production, set them in your
host's settings (Vercel: Settings → Environment Variables) and never commit
them.

| Variable                      | Required                 | What it is                                                                                                                                                               | Production value                                                  |
| ----------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `BETTER_AUTH_URL`             | Yes                      | Base URL of the app (http or https). Email links, OAuth callback URLs, the trusted origin and the passkey relying party (its host name) are built from it.               | Your canonical HTTPS origin, e.g. `https://app.example.com`       |
| `BETTER_AUTH_SECRET`          | Yes                      | At least 32 characters. Signs session cookies and encrypts two-factor secrets. See [Generate the secret](#generate-the-secret).                                          | A new random value, used only in production                       |
| `BETTER_AUTH_TRUSTED_ORIGINS` | No                       | Other origins allowed to call the auth API, comma-separated, scheme and host only. The origin of `BETTER_AUTH_URL` is always trusted.                                    | Empty, or only other sites you control. Never `localhost`         |
| `DATABASE_URL`                | Yes                      | Postgres connection string used by the app and by `pnpm db:migrate`.                                                                                                     | Neon's pooled connection string (set by the Vercel integration)   |
| `GITHUB_CLIENT_ID`            | No (set both or neither) | Client ID of your GitHub OAuth app. With both GitHub values set, "Continue with GitHub" appears.                                                                         | From the production GitHub OAuth app                              |
| `GITHUB_CLIENT_SECRET`        | No (set both or neither) | Client secret of the same GitHub OAuth app.                                                                                                                              | From the production GitHub OAuth app                              |
| `GOOGLE_CLIENT_ID`            | No (set both or neither) | Client ID of your Google OAuth client. With both Google values set, "Continue with Google" appears.                                                                      | From the production Google OAuth client                           |
| `GOOGLE_CLIENT_SECRET`        | No (set both or neither) | Client secret of the same Google OAuth client.                                                                                                                           | From the production Google OAuth client                           |
| `MAIL_PROVIDER`               | No (default `console`)   | Where outgoing email goes: `console` prints it to the server log, `memory` keeps it in memory for tests.                                                                 | A real provider you add (see [Send real email](#send-real-email)) |
| `E2E_TEST_ENDPOINTS`          | No (default `false`)     | `true` turns on the test-only endpoints of the end-to-end test, and only together with `MAIL_PROVIDER=memory`.                                                           | Leave unset or `false`                                            |
| `BREACHED_PASSWORD_CHECK`     | No (default `true`)      | `true` refuses new passwords found in Have I Been Pwned (only a 5-character hash prefix is sent; fails open if the service is down). `false` is for the automated tests. | Leave unset or `true`                                             |

`env.ts` refuses to start when only one of a provider's two values is set, so
a half-configured provider never shows a broken button. Leave both empty to
hide that provider; email and password sign-in always works.

### Generate the secret

```bash
openssl rand -base64 32
```

Use a different value in each environment (local, preview, production).
Treat the production value as permanent: changing it signs everyone out and
breaks two-factor authentication for every user who turned it on, because
their TOTP secrets are encrypted with it.

## GitHub OAuth app

GitHub sign-in uses a GitHub **OAuth app** (not a GitHub App). An OAuth app
has a single callback URL, so make one app for local development and another
for production.

1. Open [GitHub → Settings → Developer settings → OAuth Apps](https://github.com/settings/developers)
   (for an organization: the organization's Settings → Developer settings →
   OAuth Apps) and click **New OAuth app**.
2. Fill in:
   - **Application name**: what users see on GitHub's consent page, e.g.
     "Gatehouse (local)" or your product's name.
   - **Homepage URL**: `http://localhost:3000` for local, your
     `BETTER_AUTH_URL` for production.
   - **Authorization callback URL**:
     `http://localhost:3000/api/auth/callback/github` for local, or
     `<BETTER_AUTH_URL>/api/auth/callback/github` for production, e.g.
     `https://app.example.com/api/auth/callback/github`.
   - Leave **Enable Device Flow** off.
3. Click **Register application**, copy the **Client ID** into
   `GITHUB_CLIENT_ID`, then click **Generate a new client secret** and copy it
   into `GITHUB_CLIENT_SECRET`. GitHub shows the secret only once.

Better Auth asks GitHub for the `read:user` and `user:email` scopes, so it
gets the user's email even when it is private on their profile. Nothing else
needs to be configured on GitHub.

## Google OAuth client

Google sign-in needs a Google Cloud project with the Google Auth Platform
(the OAuth consent screen) configured and an OAuth client of type "Web
application".

1. In the [Google Cloud console](https://console.cloud.google.com/), create a
   project (or pick one) for the app.
2. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview)
   and click **Get started**:
   - **App information**: the app name users see on the consent screen and a
     user support email.
   - **Audience**: **External**, so any Google account can sign in
     (**Internal** limits sign-in to your Google Workspace organization).
   - **Contact information**: where Google sends notices about the project.
3. Under **Audience**, the app starts in **Testing**: only the Google
   accounts listed as test users can sign in. Add yourself as a test user for
   local work, and click **Publish app** before launch. Gatehouse only asks
   for the basic `openid`, `email` and `profile` scopes, which do not need
   Google's app verification.
4. Under **Branding**, add your production domain to **Authorized domains**
   and fill in the home page, privacy policy and terms links you have.
5. Under **Clients**, click **Create client**, choose **Web application** and
   add **Authorized redirect URIs**:
   - local: `http://localhost:3000/api/auth/callback/google`
   - production: `<BETTER_AUTH_URL>/api/auth/callback/google`, e.g.
     `https://app.example.com/api/auth/callback/google`

   No JavaScript origins are needed; the browser never talks to Google's
   APIs directly.

6. Click **Create** and copy the client ID and secret into
   `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

A Google client can hold several redirect URIs, but separate clients for
development and production (in separate projects) keep a leaked local
secret away from your users.

If Google answers `redirect_uri_mismatch`, the redirect URI it got does not
exactly match one on the client: check the scheme, the host, the port and
`BETTER_AUTH_URL`.

## Deploy to Vercel with Neon

Gatehouse runs on Vercel as a regular Next.js app. The database can be any
Postgres; this section uses [Neon](https://neon.com) through Vercel's
Marketplace integration, which creates the database and sets the connection
strings in your Vercel project.

### 1. Create the Vercel project

1. In Vercel, click **Add New → Project** and import your fork or copy of
   the repository. Vercel detects Next.js.
2. Before the first deploy, open **Settings** and set:
   - **Build and Deployment → Node.js Version**: `22.x`, the version CI uses.
   - **Environment Variables**: `ENABLE_EXPERIMENTAL_COREPACK` = `1` for
     Production and Preview. There is no committed lockfile (see
     [CLAUDE.md](../CLAUDE.md#dependencies)), so without Corepack Vercel
     would install with npm; with it, Vercel uses the pnpm version pinned in
     `package.json`'s `packageManager` field.
   - **Build and Deployment → Install Command** (turn on **Override**):

     ```bash
     pnpm install --no-frozen-lockfile
     ```

     The same command CI uses, so Vercel installs exactly the way CI does.

   - **Build and Deployment → Build Command** (turn on **Override**):

     ```bash
     DATABASE_URL="$DATABASE_URL_UNPOOLED" pnpm db:migrate && pnpm build
     ```

     This applies any new migrations to the deployment's database over a
     direct connection, then builds. If you would rather run migrations
     yourself, keep the default build command and follow
     [Run migrations from your machine](#run-migrations-from-your-machine).

### 2. Add the Neon database

1. In the Vercel project, open **Storage** and add **Neon** from the
   Marketplace (or install it from the
   [Neon integration page](https://vercel.com/marketplace/neon)). Pick a
   region close to your Vercel functions' region.
2. Connect the database to the project for **Production** and **Preview**.
   Optionally turn on a database branch for each Preview deployment, so
   previews never touch production data; the build command above migrates
   each preview branch too.
3. The integration adds the connection strings to the project, including:
   - `DATABASE_URL`: the **pooled** connection (the host contains
     `-pooler`). The app uses it; Neon's pooler handles many short-lived
     serverless connections, and it supports the protocol-level prepared
     statements the `postgres` driver sends.
   - `DATABASE_URL_UNPOOLED`: the **direct** connection. Use it for
     migrations, which Neon recommends running without the pooler.

The app and `drizzle-kit` need a connection string with a password in it. If
the integration was set up with Neon's OIDC token authentication instead
(the strings then have no password), switch to password authentication or
set `DATABASE_URL` and `DATABASE_URL_UNPOOLED` yourself from the Neon console.

Not using the integration? Create a project in the
[Neon console](https://console.neon.tech), copy the pooled connection string
into `DATABASE_URL` and the direct one into `DATABASE_URL_UNPOOLED` in Vercel.
Neon's strings include `sslmode=require`, which the `postgres` driver
understands.

### 3. Set the environment variables

In **Settings → Environment Variables**, add for **Production**:

- `BETTER_AUTH_URL`: the URL users will use, e.g. `https://app.example.com`,
  or `https://<project>.vercel.app` until you add a domain.
- `BETTER_AUTH_SECRET`: a fresh value from `openssl rand -base64 32`.
- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`,
  `GOOGLE_CLIENT_SECRET`: from the production OAuth apps above, if you use
  them.
- `MAIL_PROVIDER`: your real provider, once you have added one (see
  [Send real email](#send-real-email)).

Mark the secrets as **Sensitive**. Leave `E2E_TEST_ENDPOINTS` unset. The
build reads these variables too (`env.ts` checks them when the app is
built), so a missing required value fails the build with its name.

### 4. Deploy

Click **Deploy** (or redeploy after changing settings). When it is live:

1. Open `BETTER_AUTH_URL`, sign up with email and password, open the
   verification link and sign in.
2. Try "Continue with GitHub" and "Continue with Google". A callback error
   almost always means the callback URL on the provider does not match
   `<BETTER_AUTH_URL>/api/auth/callback/<provider>` exactly.
3. Make yourself the first admin, as described in
   [Admin area](../README.md#admin-area), by running the `UPDATE` in Neon's
   SQL editor.

When you add a custom domain later, change `BETTER_AUTH_URL` and the OAuth
callback URLs to it, and redirect the `*.vercel.app` domain to it in
**Settings → Domains**. Sign-in, email links and OAuth callbacks all use
`BETTER_AUTH_URL`, so keep one canonical domain. Passkeys are bound to its
host name too: passkeys added on the `*.vercel.app` domain stop working on
the new one, and users add them again from their security settings.

### Preview deployments

Every preview has its own URL, but `BETTER_AUTH_URL` is a single value, and
the OAuth apps only accept their registered callback URLs. Previews still
build and render; for sign-in on a preview, either:

- give a long-lived branch (say `staging`) a stable URL: set a Preview
  `BETTER_AUTH_URL` scoped to that Git branch, e.g.
  `https://<project>-git-staging-<team>.vercel.app`, with its own secret,
  and register that callback URL on separate OAuth apps; or
- use email and password sign-in on previews and test OAuth locally and in
  production.

Do not add preview URLs to `BETTER_AUTH_TRUSTED_ORIGINS` as a workaround:
`env.ts` refuses wildcards, and every listed origin is trusted with your
users' sessions.

### Run migrations from your machine

If you kept Vercel's default build command, apply migrations before each
deploy that includes a new one (`src/lib/db/migrations/`), using the direct
connection string:

```bash
DATABASE_URL="<direct connection string>" pnpm db:migrate
```

Never run `pnpm db:seed` against production: it creates demo users with a
public password. It refuses when `NODE_ENV` is `production` or the database
is not on your machine.

## Send real email

Out of the box `MAIL_PROVIDER` is `console`, which in production logs only
the recipient and subject of each message, never the body with its links.
That means nobody can verify their email, reset a password or open an
invitation until you add a real provider. To add one (Resend, Postmark,
SMTP, ...):

1. Add the provider's package with `pnpm add <package>`.
2. Add its settings (API key, from address) to `envSchema` in
   [`src/lib/env.ts`](../src/lib/env.ts) and to `.env.example`.
3. Add its name to `mailProviders` in
   [`src/lib/mail/types.ts`](../src/lib/mail/types.ts) and a `case` in
   `createMailer` in [`src/lib/mail/index.ts`](../src/lib/mail/index.ts); the
   comment there has a Resend example.
4. Verify your sending domain with the provider (SPF and DKIM records), so
   messages are not marked as spam.
5. Set `MAIL_PROVIDER` and the new variables in Vercel.

The auth flows send email without waiting for it (see `sendInBackground` in
[`src/lib/auth.ts`](../src/lib/auth.ts)), so a slow provider does not reveal
which emails have accounts. On Vercel a function can be stopped once the
response is sent, which can cut such a send short. Keep it running with
[`after()`](https://nextjs.org/docs/app/api-reference/functions/after) from
`next/server` in `sendInBackground`; it runs until the route's maximum
duration, best effort. For guaranteed delivery, put the message on a queue
instead.

## Production checklist

Go through this before real users sign up.

- [ ] **HTTPS and secure cookies.** `BETTER_AUTH_URL` is your `https://`
      origin. Auth cookies are then `Secure`, `HttpOnly` and `SameSite=Lax`,
      and named `__Secure-gatehouse.session_token`; check in the browser's
      developer tools after signing in. A production deployment on plain HTTP
      gets cookies the browser refuses, so sign-in fails instead of sending
      sessions in clear text (see [Sessions and cookies](../README.md#sessions-and-cookies)).
- [ ] **A production-only secret.** `BETTER_AUTH_SECRET` is a fresh value of
      at least 32 characters, stored as a sensitive variable, and different
      from every other environment.
- [ ] **Trusted origins.** `BETTER_AUTH_TRUSTED_ORIGINS` is empty or lists
      only other sites you control, with no `localhost` and no preview URLs
      (see [Trusted origins](../README.md#trusted-origins)).
- [ ] **Rate-limit storage.** Rate limits are stored in the database
      (`storage: "database"` in [`src/lib/rate-limit.ts`](../src/lib/rate-limit.ts)),
      so every serverless instance shares the counters; this needs the
      `rate_limit` table from the migrations. Vercel sends the client IP in
      `x-forwarded-for`. Behind another proxy (Cloudflare, a load balancer),
      set `advanced.ipAddress` in `src/lib/auth.ts` so limits apply per user
      and not per proxy (see [Rate limiting](../README.md#rate-limiting)).
- [ ] **A real mail provider.** `MAIL_PROVIDER` names a provider that
      delivers mail, from a verified domain, kept alive after the response
      (see [Send real email](#send-real-email)). Never `memory` in
      production: messages would be kept in memory and lost.
- [ ] **No test endpoints.** `E2E_TEST_ENDPOINTS` is unset or `false`.
- [ ] **Breached-password check on.** `BREACHED_PASSWORD_CHECK` is unset or
      `true`, and the server can reach `api.pwnedpasswords.com` (see
      [Breached passwords](../README.md#breached-passwords)).
- [ ] **OAuth apps.** The production GitHub and Google apps use
      `<BETTER_AUTH_URL>/api/auth/callback/github` and `/google`, the Google
      app is published, and the local apps' secrets are not used in
      production.
- [ ] **Migrations.** The production database has every migration applied,
      through the build command or `pnpm db:migrate` with the direct
      connection string.
- [ ] **No demo data.** `pnpm db:seed` was never run against production, and
      the first admin was made with the `UPDATE` from the README.
