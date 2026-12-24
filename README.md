# Gatehouse

A Next.js starter with a complete, tested auth setup built on [Better Auth](https://better-auth.com).

> Work in progress. Progress is tracked in [ROADMAP.md](./ROADMAP.md).

## Planned features

- GitHub and Google OAuth
- Email and password with email verification and password reset
- Two-factor authentication (TOTP) with backup codes
- Protected routes and server-side session checks
- Active session management, account linking, account deletion
- Organizations, invitations and roles
- Rate limiting and secure cookie defaults

## Stack

Next.js 16 · React 19 · TypeScript · Better Auth · Drizzle ORM · Postgres · Tailwind CSS 4 · Vitest

## Getting started

```bash
pnpm install
cp .env.example .env.local   # fill in the values
pnpm dev
```

Open http://localhost:3000.

## Scripts

| Command          | What it does               |
| ---------------- | -------------------------- |
| `pnpm dev`       | Start the dev server       |
| `pnpm build`     | Production build           |
| `pnpm lint`      | ESLint                     |
| `pnpm typecheck` | TypeScript check           |
| `pnpm test`      | Unit and integration tests |
| `pnpm format`    | Format with Prettier       |

## Rate limiting

Every `/api/auth/*` endpoint is rate limited per client IP, in every
environment, by Better Auth. Counters are stored in the `rate_limit` table
(run `pnpm db:migrate`), so all server instances share them. All limits live
in [`src/lib/rate-limit.ts`](./src/lib/rate-limit.ts):

| Endpoint                                                        | Limit per IP                                   |
| --------------------------------------------------------------- | ---------------------------------------------- |
| `/sign-in/email`                                                | 5 per minute                                   |
| `/sign-up/email`                                                | 5 per 10 minutes                               |
| `/request-password-reset`                                       | 3 per 10 minutes                               |
| `/send-verification-email`                                      | 3 per 10 minutes                               |
| other `/sign-in/*` (OAuth), `/change-password`, `/change-email` | 3 per 10 seconds (Better Auth's built-in rule) |
| everything else                                                 | 100 per minute                                 |

Over a limit the API answers `429 Too Many Requests` with an `X-Retry-After`
header (seconds to wait), and the endpoint does not run, so no email is sent
and no password is checked. Only browser (HTTP) requests are counted, not
`auth.api` calls made on the server. The client IP is read from
`x-forwarded-for`; behind your own proxy, set
`advanced.ipAddress.trustedProxies` or `ipAddressHeaders` in
`src/lib/auth.ts` (see the
[Better Auth docs](https://www.better-auth.com/docs/concepts/rate-limit)).

## Contributing

See [CLAUDE.md](./CLAUDE.md) for the conventions (branches, commits, tests, PRs).

## License

MIT
