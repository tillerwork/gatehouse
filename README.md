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

## Contributing

See [CLAUDE.md](./CLAUDE.md) for the conventions (branches, commits, tests, PRs).

## License

MIT
