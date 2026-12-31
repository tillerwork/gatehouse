# CLAUDE.md

Rules for anyone (human or agent) contributing to Gatehouse. Follow them exactly.

Also read `AGENTS.md`: this repo uses Next.js 16, whose APIs differ from older versions. Check the guides in `node_modules/next/dist/docs/` before writing Next.js code (for example, `middleware.ts` is now `proxy.ts`).

## What this repo is

A Next.js starter with a complete, tested auth setup built on [Better Auth](https://better-auth.com/docs): GitHub and Google OAuth, email/password with verification, password reset, two-factor auth, session management, organizations, invitations and roles. The work is planned in `ROADMAP.md` and tracked as GitHub issues labeled `ready`.

## Stack

- Next.js 16 (App Router, `src/` dir), React 19, TypeScript (strict)
- Better Auth for all auth logic; Drizzle ORM with Postgres
- Tailwind CSS 4 for UI
- Vitest for tests; PGlite (`@electric-sql/pglite`) as the in-process Postgres for DB tests
- pnpm 10, Node 22

## Commands

```bash
pnpm install
pnpm dev            # local server on :3000
pnpm format         # prettier --write
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e       # Playwright smoke test against next build + next start (needs DATABASE_URL, migrated)
pnpm build
pnpm db:generate    # write a migration after changing src/lib/db/schema
pnpm db:migrate     # apply migrations to DATABASE_URL
pnpm db:up          # start the local Postgres from docker-compose.yml
pnpm db:seed        # apply migrations, then add demo users and an organization
```

All five checks (`format:check`, `lint`, `typecheck`, `test`, `build`) must pass locally before pushing. CI runs the same steps in the `CI` check.

## Dependencies

- `pnpm-lock.yaml` is not committed (it is in `.gitignore`); commits are made through the GitHub API, which cannot carry a lockfile of that size.
- To keep installs reproducible anyway, every version in `package.json` is exact (no `^` or `~`; `.npmrc` has `save-exact=true`), and `pnpm-workspace.yaml` sets `minimumReleaseAge` so brand-new releases are not installed.
- Add packages with `pnpm add <pkg>` (or `pnpm add -D`), which writes the exact version. Prefer few, well-known packages.

## Layout

- `src/app/` routes and pages; auth API handler at `src/app/api/auth/[...all]/route.ts`
- `src/proxy.ts` optimistic route protection (Next.js 16's replacement for middleware): it only checks that a session cookie exists, with `getSessionCookie` from `better-auth/cookies` (with the app's `COOKIE_PREFIX`), and the redirect rules live in `src/lib/route-protection.ts`. It never replaces a server-side session check.
- `src/lib/` server and shared code (`auth.ts`, `auth-client.ts`, `session.ts`, `env.ts`, `db/`)
  - Client components use `authClient` from `auth-client.ts`; server components, actions and route handlers use `getSession()` from `session.ts`. Nothing else imports Better Auth directly.
  - Protected code checks the session on the server with `session.ts`: `requireSession()` in pages and layouts (redirects to `/sign-in`), `requireActionSession()` in server actions (throws `UnauthorizedError`) and `withSession(handler)` around route handlers (answers 401). Call it in every protected page as well as its layout; layouts do not re-render on client-side navigation.
  - `getLinkedAccounts()` in `session.ts` lists the signed-in user's sign-in methods (provider id and link date only, never tokens); `sign-in-methods.ts` turns them into what the dashboard and `/settings/accounts` show
  - `/settings/accounts` links accounts with `authClient.linkSocial` and unlinks them through the `unlinkSignInMethod` server action, which calls `unlinkProvider()` in `session.ts`. `unlinkDecision()` in `sign-in-methods.ts` is the last-method guard: never remove a user's only way to sign in
  - `session-policy.ts` holds the session lifetime and cookie settings (prefix `gatehouse.`, `HttpOnly`, `SameSite=Lax`, `Secure` over HTTPS and in production); `auth.ts` passes them to Better Auth and `proxy.ts` uses `COOKIE_PREFIX`. Tests refer to the session cookie as `SESSION_COOKIE_NAME`, never by a literal name. Extra trusted origins come from `BETTER_AUTH_TRUSTED_ORIGINS` in `env.ts`
  - `rate-limit.ts` holds every auth rate limit (default and the stricter per-endpoint rules); `auth.ts` passes it to Better Auth with database storage. Tests that send many requests for another reason give each one its own IP with `newClientIpHeaders()` from the test-only `test-client-ip.ts`
  - `two-factor.ts` holds the two-factor (TOTP + backup codes) plugin options and the flow; `auth.ts` adds Better Auth's `twoFactor` plugin with them. `/settings/security` turns 2FA on and off and makes new backup codes through `authClient.twoFactor`, and the sign-in form sends users with 2FA on to the `/two-factor` code step. Tests compute TOTP codes from the `otpauth://` URI with the test-only `totp-test-utils.ts`
  - `/settings/sessions` lists the user's sessions with `listActiveSessions()` in `session.ts` (tokens never leave the server; `session-list.ts` and `user-agent.ts` turn them into rows) and ends them through the `revokeSession` / `revokeOtherSessions` server actions, which call `revokeSessionById()` / `revokeOtherSessions()` in `session.ts`. Only the user's own sessions can be ended, and never the current one by id
  - `profile.ts` holds the profile rules (pure, shared by client and server): a display name of 1 to 80 characters (trimmed) and an optional `https:` avatar URL. `/settings/profile` (`ProfileForm`) checks them and saves through `authClient.updateUser`, then calls `router.refresh()` so server pages such as the dashboard show the change (the header updates through `useSession`). `profile-plugin.ts` is a small app plugin whose `before` hook on `/update-user` enforces the same rules on the server (400 `INVALID_PROFILE_NAME` / `INVALID_AVATAR_URL`)
  - `change-email.ts` holds the change-email flow (pure, shared by client and server): `user.changeEmail` is on in `auth.ts`, and `/settings/profile` (`ChangeEmailForm`) calls `authClient.changeEmail`. Better Auth emails a link to the new address through `sendVerificationEmail`, which tells it apart from a sign-up link with `isChangeEmailToken()` and sends `changeEmailEmail` from `mail/templates.ts`; the email changes only when the link is opened, which lands on `CHANGE_EMAIL_CALLBACK_URL` (`ChangeEmailNotice` shows the result). An address another account uses gets the same answer and no email
  - `change-password.ts` holds the change-password flow (pure, shared by client and server): `/settings/security` shows `ChangePasswordForm` to users with a password (a `credential` account) and a hint to set one through `/forgot-password` to GitHub/Google-only users. The form checks the fields with `validateChangePassword()` (the new password follows sign-up's `validateNewPassword()`) and calls `authClient.changePassword`; Better Auth checks the session and the current password (400 `INVALID_PASSWORD`). "Sign out of all other devices" is checked by default (`revokeOtherSessions`): every session is deleted and this browser gets a new one. `/change-password` has its own limit in `rate-limit.ts`
  - `breached-password.ts` holds the breached-password check (pure, shared by client and server): the endpoints it covers and their password field (`NEW_PASSWORD_FIELDS`: `/sign-up/email`, `/reset-password`, `/change-password`), the 400 `PASSWORD_COMPROMISED` message and the 3-second timeout. `breached-password-plugin.ts` is a small app plugin whose `before` hook looks the new password up with Better Auth's `isPasswordCompromised` (Have I Been Pwned range API, only a 5-character SHA-1 prefix is sent) and fails open with one log line, never the password, when the service cannot answer. `BREACHED_PASSWORD_CHECK` turns it on (default) or off; `vitest.config.ts` and `playwright.config.ts` set it to `false`, and `auth.breached-password.test.ts` turns it back on through `createAuth(db, { breachedPasswords })` with a stubbed `fetch`
  - `magic-link.ts` holds the magic link (email sign-in link) flow (pure, shared by client and server): links last `MAGIC_LINK_TOKEN_TTL_SECONDS` (10 minutes), work once and fail back to `MAGIC_LINK_ERROR_PATH` (`/sign-in?via=magic-link&error=...`; `via` keeps them apart from OAuth errors). `magic-link-plugin.ts` passes Better Auth's `magicLink` plugin its options (`disableSignUp`, hashed tokens, redirects pinned by `withMagicLinkCallbacks()`): every request gets the same answer, but only an existing, unbanned account without two-factor gets a link (two-factor accounts get `magicLinkUnavailableEmail` instead). `magicLinkGuardPlugin()` checks again when the link is opened, before the session is created, because Better Auth's two-factor step only covers password sign-ins; it must stay before `admin` in `createAuth`. `/sign-in` shows `MagicLinkForm` (`authClient.signIn.magicLink`) and `MagicLinkNotice` for failed links
  - `passkey.ts` holds the passkey (WebAuthn) flow and the name rules (pure, shared by client and server): the relying party ID and origin come from `BETTER_AUTH_URL` (`passkeyRelyingParty()`), names are 1 to 64 characters, and `passkeyErrorMessage()` / `isPasskeyCancelled()` turn client errors into messages. `passkey-plugin.ts` passes Better Auth's `passkey` plugin (`@better-auth/passkey`) its options (`userVerification: "required"`, so a passkey is two factors and signs in two-factor accounts without a code; adding one needs a fresh session) and `passkeyGuardPlugin()` enforces the name rules on `/passkey/verify-registration` and `/passkey/update-passkey`. `/settings/security` lists passkeys with `listPasskeys()` in `session.ts` (labels only, never the credential id or public key) and adds and deletes them through `authClient.passkey` (`PasskeySettings`); `/sign-in` shows `PasskeySignIn` (`authClient.signIn.passkey`) once `usePasskeySupport()` says the browser can. Banned accounts cannot sign in with one. Tests answer WebAuthn ceremonies with the test-only software authenticator in `passkey-test-utils.ts`
  - `username.ts` holds the username rules and sign-in field logic (pure, shared by client and server): 3 to 30 characters of letters, digits, `.` and `_` (starting and ending with a letter or digit, no `..`), not in `RESERVED_USERNAMES`, stored trimmed and lower case (`normalizeUsername()`). `username-plugin.ts` passes Better Auth's `username` plugin these rules (`usernameValidator`, `post-normalization`, `displayUsername: false`) and `usernameGuardPlugin()`, which must stay before `username` in `createAuth`, answers 400 `INVALID_USERNAME` with the reason on `/update-user`, refuses a username on `/sign-up/email` (400 `USERNAME_NOT_ON_SIGN_UP`, so sign-up cannot test names) and answers a malformed username at `/sign-in/username` with the same 401 `INVALID_USERNAME_OR_PASSWORD` as an unknown one. `/is-username-available` is in `disabledPaths` (404). `/settings/profile` sets the username (`UsernameForm`, `authClient.updateUser`); `SignInForm` has one "Email or username" field and calls `authClient.signIn.email` when it has an "@" and `authClient.signIn.username` otherwise (`signInIdentifier()`), showing one message for a wrong email, username or password. `/sign-in/username` has the same limit as `/sign-in/email` in `rate-limit.ts`, and two-factor users still get the code step
  - `delete-account.ts` holds the account deletion flow: the danger zone on `/settings` (`DeleteAccountForm`) asks for the email to be typed and, when the account has one, the password, then calls `authClient.deleteUser`. `delete-account-guard.ts` is a Better Auth `before` hook that makes the password required whenever the account has one; GitHub/Google-only users need a fresh session instead. Sessions, linked accounts and two-factor data go with the user
  - `organizations.ts` holds the organization flow and the name/slug rules (pure, shared by client and server); `organization-plugin.ts` passes Better Auth's `organization` plugin its options, with hooks that refuse a bad name or slug on create and update. `/settings/organizations` lists the user's organizations with `getOrganizations()` in `session.ts` and creates them (`CreateOrganizationForm`); the creator is the `owner`. The active organization lives on the session (`activeOrganizationId`); the header's `OrganizationSwitcher` and the list change it with `authClient.organization.setActive`, which only accepts organizations the user is a member of
  - `invitations.ts` holds the invitation flow, the roles the invite form offers (`member`, `admin`) and `canInvite()` (pure). `organization-plugin.ts` sets the invitation options (48-hour expiry, verified email required to view, accept or decline) and sends the invitation email (`invitationEmail` in `mail/templates.ts`) through the mailer with a link to `/invitations/<id>`. Owners and admins of the active organization see `InviteMemberForm` on `/settings/organizations` (`getActiveMembership()` in `session.ts`); Better Auth checks the role again. `/invitations/[id]` is protected and shows the invitation only to its recipient (`getInvitationForUser()` in `session.ts`), with Accept and Decline (`InvitationResponse`) through `authClient.organization`
  - `permissions.ts` holds the organization roles and permissions in one place (pure, shared by client and server): the statements and the `owner`, `admin` and `member` roles built with Better Auth's access-control helpers (`createAccessControl`, Better Auth's default statements plus the owner-only `ownership: ["transfer"]`). `organization-plugin.ts` and `auth-client.ts` both get its `ac` and `roles`. Server actions check a permission with `hasPermission()` in `session.ts` before they change anything; the UI hides what the viewer cannot do with `roleHasPermission()` and `memberActions()`, and `canInvite()` is built on them. `/settings/organizations` lists the active organization's members (`getActiveOrganizationMembers()` in `session.ts`, `MemberList`) and changes them through the `removeMember`, `updateMemberRole` and `transferOwnership` server actions, which call `removeOrganizationMember()`, `changeMemberRole()` and `transferOrganizationOwnership()` in `session.ts`. Members cannot remove anyone or change roles; admins manage members but never touch an owner; only owners hand over ownership (the new owner is promoted first, then the old one becomes an admin), and an organization always keeps an owner. Better Auth checks every one of these again
  - `leave-organization.ts` holds the leave flow (pure, shared by client and server): `/settings/organizations` shows `LeaveOrganization` for the active organization, which asks for a second click and calls `authClient.organization.leave` (Better Auth deletes the user's own membership and clears `activeOrganizationId` on the session), then `router.refresh()`. Every member may leave except the only owner: `canLeaveOrganization()` disables the button with `ONLY_OWNER_MESSAGE`, and Better Auth refuses it anyway (400 `YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER`)
  - `delete-organization.ts` holds the delete flow (pure, shared by client and server): owners of the active organization (`canDeleteOrganization()`, the `organization: ["delete"]` permission) see `DeleteOrganizationForm` on `/settings/organizations`, which asks for the slug to be typed (`slugConfirmationMatches()`; nothing is sent until it matches) and calls `authClient.organization.delete`, then `router.refresh()`. Better Auth refuses admins and members (403 `YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_ORGANIZATION`) and deletes the members, invitations and organization in one transaction; the `afterDeleteOrganization` hook in `organization-plugin.ts` clears `activeOrganizationId` on every other session that had it
  - `teams.ts` holds the teams flow and the name rules (pure, shared by client and server): `TEAMS_OPTIONS` turns on Better Auth's organization teams with no default team and the last team removable (schema from the Better Auth CLI, migration `0007_teams`), names are trimmed and 1 to `TEAM_NAME_MAX_LENGTH` (64) characters, and `canManageTeams()` says who sees the controls. The `beforeCreateTeam` / `beforeUpdateTeam` hooks in `organization-plugin.ts` refuse other names with 400 `INVALID_TEAM_NAME`. `/settings/organizations` shows `TeamManager` for the active organization with the teams from `getActiveOrganizationTeams()` in `session.ts` (every team for owners and admins, only their own teams for members). Changes go through `authClient.organization.createTeam` / `updateTeam` / `removeTeam` / `addTeamMember` / `removeTeamMember`, then `router.refresh()`. Better Auth refuses members (403), looks teams up within the request's organization and only adds members of that organization; leaving or being removed from an organization takes the user out of its teams, and deleting an organization deletes its teams
  - `admin.ts` holds the app-level admin area in one place (pure, shared by client and server): the app roles on `user.role` (`user`, and `admin` with only `user: ["list", "get", "ban"]`, built with Better Auth's access-control helpers), the list query and paging, the ban lengths and reason rules. App roles are separate from organization roles. `admin-plugin.ts` passes Better Auth's `admin` plugin its options; impersonation is off (no role has `impersonate`, and `adminUserIds` stays empty). `/admin` is checked on the server with `requireAdmin()` in `session.ts` (signed out goes to `/sign-in`, anyone without the role gets a 404; `RequireAdmin` in the layout, `requireAdmin()` in each page). The page lists users with `listUsersForAdmin()` (`AdminUserSearch`, `AdminUserList`, `AdminUserPagination`) and bans and unbans through the `banUser` / `unbanUser` server actions, which check `hasAdminPermission()` and call `banUserAsAdmin()` / `unbanUserAsAdmin()`. Banning ends the user's sessions and blocks sign-in (403 `BANNED_USER`) until unbanned or expired; admins cannot ban themselves. Better Auth checks every one of these again
  - `security-log.ts` holds the security activity log (pure, shared by client and server): the event types (`SECURITY_EVENT_TYPES`), sign-in methods, labels, `SECURITY_LOG_LIMIT` (50) and `toSecurityActivityRows()`. `security-log-plugin.ts` is an app plugin (after the others, before `nextCookies`) with the `security_event` table in its `schema` (generated by the Better Auth CLI, migration `0008_security_events`; rows cascade with the user). Its `before` hooks note the user behind the session cookie and the account a reset or change-email token is for, its `databaseHooks` note accounts linked and unlinked, and its one `after` hook writes the request's events once the endpoint has finished: noted events only on success, a new session on a sign-in path as `sign_in` (with the method), a wrong code on `/two-factor/verify-*` as `two_factor_failed`. A first TOTP code from a signed-in user is `two_factor_enabled`, not a sign-in. Only the type, a short detail, the request IP (`x-forwarded-for` with one address) and a device summary are stored, never tokens, codes, passwords or emails; any failure is caught and logged with the event type and error message only. `GET /security-events` (session required) returns the user's own last 50, newest first; `/settings/security` shows them through `listSecurityEvents()` in `session.ts` (`SecurityActivity`)
  - `error-pages.ts` holds the 404 and error page copy and `errorReference()` (pure). `src/app/not-found.tsx` (unmatched URLs and every `notFound()`, such as `/admin` for non-admins) stays a Server Component that reads nothing from the request, because Next.js sends the root `not-found` with every route. `src/app/error.tsx` (errors below the root layout) and `src/app/global-error.tsx` (errors in the root layout; brings its own `<html>`, `<body>` and `globals.css`) render `ErrorFallback`: fixed copy, a `retry()` button and at most the error's digest as a reference, never its message or stack, and it logs the error to the console in development only. Both pages show `RecoveryLinks` (home, plus the dashboard when `useSession()` has a user)
  - `test-mail-endpoint.ts` holds the test-only `GET /api/test/mail?to=<email>` (`src/app/api/test/mail/route.ts`), which returns the latest captured email for the end-to-end test. It answers only when `E2E_TEST_ENDPOINTS=true` and `MAIL_PROVIDER=memory` (404 otherwise), and awaits `connection()` so it is never prerendered with the build's environment
  - `passkey-test-utils.ts` is test-only: `createTestAuthenticator(origin)` answers registration and authentication options with a real P-256 key pair (`none` attestation), with overrides for a wrong origin, a wrong relying party, no user verification or a foreign key
  - `auth-test-utils.ts` is test-only: `createTestSession(db)` saves a user and returns signed-in `headers` via Better Auth's `testUtils` plugin
- `src/lib/db/` database: `index.ts` (Drizzle client from `env.DATABASE_URL`), `schema/` (tables, re-exported from `schema/index.ts`), `migrations/` (generated by `pnpm db:generate`, applied by `pnpm db:migrate`; config in `drizzle.config.ts`) and `test-utils.ts` (`createTestDb()` for tests)
  - `seed.ts` holds the demo data and `seedDemoData(db, { hashPassword })` (no `server-only` imports, tested against PGlite): two verified email/password users and an organization they own and belong to, written in one transaction and safe to run again (existing rows are kept as they are). `checkSeedTarget()` refuses `NODE_ENV=production` always and non-local databases unless `--allow-remote`. `scripts/db-seed.ts` (`pnpm db:seed`, run with tsx) loads `.env*` like `next dev`, applies the migrations and calls it with `hashPassword` from `better-auth/crypto`, Better Auth's default hasher
- `docker-compose.yml` local Postgres for `pnpm db:up`; its user, password, database and port must match `DATABASE_URL` in `.env.example` (`src/lib/db/local-database.test.ts` checks this)
- `e2e/` Playwright end-to-end tests (`pnpm test:e2e`, config in `playwright.config.ts`): a smoke test of email sign-up, verification, sign-in, dashboard and sign-out (`sign-up-sign-in.spec.ts`), and the 404 page for an unknown URL (`error-pages.spec.ts`). Playwright starts `next start` (after `next build` locally; CI builds in an earlier step) with `MAIL_PROVIDER=memory`, `E2E_TEST_ENDPOINTS=true` and `BREACHED_PASSWORD_CHECK=false`, and CI gives it a Postgres service container
- `scripts/` command-line scripts run with tsx; they never import `server-only` modules
- `src/components/` UI components
- Tests live next to the code as `*.test.ts(x)`

## Testing rules

- Tests never call real external services: no real GitHub/Google OAuth, no real email, no network. The end-to-end test talks only to the app it starts and its database.
- DB tests use a fresh PGlite database per test file with migrations applied (helper in `src/lib/db/`).
- OAuth: test provider configuration, redirect/callback URL building and account handling with mocked provider responses.
- Email: use the pluggable mailer; tests capture sent messages instead of sending.
- Every behavior change comes with tests. Every `security` issue needs tests that prove the protection (for example: signed-out request is redirected, wrong role gets 403, rate limit returns 429, cookie has `HttpOnly`/`Secure`/`SameSite`).

## Better Auth rules

- Check the current Better Auth docs for any API you use; do not guess option names.
- One server instance in `src/lib/auth.ts`, one client in `src/lib/auth-client.ts`.
- Schema changes go through the Better Auth CLI / Drizzle migrations; commit the generated migration.
  - Auth tables: `pnpm exec auth generate --config src/lib/auth.ts --output src/lib/db/schema/auth.ts --yes`, then `pnpm db:generate`. Never edit `schema/auth.ts` by hand.
  - The CLI cannot load modules that import `server-only` (`auth.ts`, `env.ts`, `db/index.ts`, `mail/index.ts`). Remove those imports only for the CLI run and put them back before committing.
- Read secrets only through `src/lib/env.ts` (once it exists). Never hard-code secrets, and never commit `.env*` files other than `.env.example`.
- When a feature needs a new env var, add it to `.env.example` with a comment, and a placeholder in `.github/workflows/ci.yml` if the build needs it.

## Branches and commits

- Never commit to `main` directly. One branch and one PR per issue.
- Branch names: `feat/<issue>-<slug>`, `fix/<issue>-<slug>`, `docs/<issue>-<slug>`, `chore/<issue>-<slug>`, `test/<issue>-<slug>`.
- Conventional Commits: `type(scope): summary` in the imperative, lower case, no period, max 72 chars.
  - Types: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `ci`, `build`
  - Scopes: `auth`, `db`, `ui`, `api`, `config`, `test`, `ci`, `docs`, `deps`, `repo`
- Split a PR into 2-3 commits by meaning (for example: implementation, then tests, then docs). Each commit has a short body explaining why, and ends with:

  ```
  Co-Authored-By: Claude <noreply@anthropic.com>
  ```

## Pull requests

- Title = the main commit header. Body follows `.github/pull_request_template.md`, includes `Closes #<issue>` and the checks you ran.
- PRs for issues labeled `security` fill in the "Security notes" section and carry the `security` label.
- Merge with squash once the `CI` check is green.
- If CI cannot be made green after 3 fix attempts, comment on the PR with what fails and add the `needs-human` label to the PR and the issue.
- When an issue is done, tick its line in `ROADMAP.md` in the same PR.

## Labels

- `ready` the issue is specified and can be picked up
- `needs-human` blocked; a person must look at it. Automated runs skip anything with this label
- `security` touches authentication, sessions, permissions or secrets; needs tests proving the protection
- `feature`, `maintenance`, `docs` kind of work

## Never

- Commit secrets, real tokens or real user data
- Disable a check, skip tests, or weaken a security default to make CI pass
- Change repository settings, rulesets or labels' meaning
