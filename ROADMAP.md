# Roadmap

Each line is one GitHub issue and one pull request, done roughly in order. Tick the line in the PR that closes it.

## 1. Foundation

- [x] Typed environment variables with validation (`src/lib/env.ts`)
- [x] Drizzle ORM + Postgres client, migration setup and PGlite test helper
- [x] Better Auth server instance, Drizzle adapter, auth schema and API route
- [x] Better Auth client and server-side `getSession` helper

## 2. Sign-in methods

- [x] Email/password sign-up and sign-in (server config + tests)
- [x] Sign-in and sign-up pages with validation and error states
- [x] GitHub OAuth provider and sign-in button
- [ ] Google OAuth provider and sign-in button
- [ ] Sign-out and user menu in the header
- [ ] Pluggable mailer (console in dev, captured in tests)
- [ ] Email verification flow
- [ ] Password reset flow

## 3. Protecting the app

- [ ] Route protection with `proxy.ts` for `/dashboard` and `/settings`
- [ ] `requireSession()` helper for server actions and route handlers
- [ ] Dashboard page with profile and linked accounts
- [ ] Link and unlink GitHub/Google accounts from settings

## 4. Hardening

- [ ] Rate limiting for auth endpoints
- [ ] Secure session and cookie settings, trusted origins
- [ ] Two-factor authentication (TOTP) with backup codes
- [ ] Active sessions page with revoke
- [ ] Delete account with confirmation

## 5. Organizations and roles

- [ ] Organizations: create, list and switch active organization
- [ ] Invitations: invite by email, accept and decline
- [ ] Roles and permissions (owner, admin, member) with an access-control helper
- [ ] Admin page: list users, ban and unban

## 6. Developer experience and docs

- [ ] Local Postgres with Docker Compose and a seed script
- [ ] Playwright end-to-end smoke test for email sign-up and sign-in
- [ ] Setup guide: OAuth apps, environment variables, deploying to Vercel with Neon
