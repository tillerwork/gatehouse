# Recipes

Short, step-by-step guides for the three changes people make most often to
Gatehouse. Each lists the files to touch and a code example that follows
the current code. For why things are built this way, read the
[architecture overview](./architecture.md); for the rules every change
follows (branches, commits, tests), read [CLAUDE.md](../CLAUDE.md).

- [Add a protected page](#add-a-protected-page)
- [Add a server action that checks an organization permission](#add-a-server-action-that-checks-an-organization-permission)
- [Add a Better Auth plugin](#add-a-better-auth-plugin)

## Add a protected page

A page only signed-in users may see, for example `/projects`. The session
is checked twice: optimistically in `src/proxy.ts` (cookie present or not)
and for real on the server with `requireSession()`. The proxy only saves a
render for signed-out visitors; the server check is what keeps them out.

Files to touch:

- [`src/lib/route-protection.ts`](../src/lib/route-protection.ts): add the
  prefix to `PROTECTED_ROUTE_PREFIXES`, so signed-out visitors are sent to
  `/sign-in?callbackURL=<path>` and come back after signing in.
- [`src/proxy.ts`](../src/proxy.ts): add the same prefix to
  `config.matcher`. It must be a literal (Next.js reads it at build time),
  so keep it in step with `PROTECTED_ROUTE_PREFIXES` by hand.
- A layout and a page for the route, under `src/app/<route>/`.
- Tests: [`src/lib/route-protection.test.ts`](../src/lib/route-protection.test.ts)
  and [`src/proxy.test.ts`](../src/proxy.test.ts) for the redirect rules,
  [`src/app/protected-routes.test.tsx`](../src/app/protected-routes.test.tsx)
  for the server check.

A page under `/dashboard` or `/settings` is already covered by the proxy
and by that section's layout; it only needs its own `requireSession()` call.

The rules and the matcher:

```ts
// src/lib/route-protection.ts
export const PROTECTED_ROUTE_PREFIXES = [
  "/dashboard",
  "/settings",
  "/invitations",
  "/admin",
  "/projects",
] as const;

// src/proxy.ts
export const config = {
  matcher: [
    "/dashboard/:path*",
    "/settings/:path*",
    "/invitations/:path*",
    "/admin/:path*",
    "/projects/:path*",
    "/sign-in",
    "/sign-up",
    "/two-factor",
  ],
};
```

The layout checks the session inside `<Suspense>`, because with Cache
Components a request read cannot be prerendered, as the dashboard's
[layout](../src/app/dashboard/layout.tsx) does:

```tsx
// src/app/<route>/layout.tsx
import { Suspense } from "react";
import { ProtectedFallback } from "@/components/protected-fallback";
import { RequireSession } from "@/components/require-session";

export default function ProjectsLayout({ children }: LayoutProps<"/projects">) {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-6 py-12">
      <Suspense fallback={<ProtectedFallback />}>
        <RequireSession callbackURL="/projects">{children}</RequireSession>
      </Suspense>
    </main>
  );
}
```

The page checks again. Layouts do not re-render on client-side navigation
and do not stop their pages from rendering, so a layout check alone is not
enough:

```tsx
// src/app/<route>/page.tsx
import { requireSession } from "@/lib/session";

export default async function ProjectsPage() {
  const { user } = await requireSession({ callbackURL: "/projects" });
  return <h1 className="text-2xl font-semibold">Projects for {user.name}</h1>;
}
```

`requireSession()` redirects by throwing, so never call it inside a `try`
block. In a server action use `requireActionSession()` (throws
`UnauthorizedError`), and in a route handler wrap it with `withSession()`
(answers 401); all three live in [`src/lib/session.ts`](../src/lib/session.ts).

Tests to add: `/projects` and `/projects/1` are protected and `/projectsx` is
not (`route-protection.test.ts`), the matcher runs on `/projects`
(`proxy.test.ts`), and the page and layout redirect a request without a
valid session to `/sign-in` while rendering for a signed-in one
(`protected-routes.test.tsx`, which runs the real `requireSession()` on
PGlite).

## Add a server action that checks an organization permission

An action only some roles of the active organization may run, for example
"archive a project". Server actions can be POSTed to directly, so the input
is untrusted and the check happens in the action, not in the UI.

Files to touch:

- [`src/lib/permissions.ts`](../src/lib/permissions.ts): the statements and
  roles. Add a resource and its actions to `statement`, and give them to the
  roles that should have them. The server (`organization-plugin.ts`) and
  the client (`auth-client.ts`) both read this file, so they always agree.
- The action, in an `actions.ts` next to the page, like
  [`src/app/settings/organizations/actions.ts`](../src/app/settings/organizations/actions.ts).
- The component that calls it, which hides the button with
  `roleHasPermission()` for roles that lack the permission (a convenience
  only; the server checks again).
- Tests: [`src/lib/permissions.test.ts`](../src/lib/permissions.test.ts) for
  the roles, and an `actions.test.ts` next to the action, like
  [`src/app/settings/organizations/actions.test.ts`](../src/app/settings/organizations/actions.test.ts).

A new permission, for owners and admins but not members:

```ts
// src/lib/permissions.ts
export const statement = {
  ...defaultStatements,
  ownership: ["transfer"],
  project: ["archive"],
} as const;

export const owner = ac.newRole({
  ...ownerAc.statements,
  ownership: ["transfer"],
  project: ["archive"],
});

export const admin = ac.newRole({
  ...adminAc.statements,
  project: ["archive"],
});
```

The action checks the session first, then the input, then the permission.
`hasPermission()` asks Better Auth about the signed-in user's role in the
active organization (pass an `organizationId` to check another one), and
answers `false` when nobody is signed in, no organization is active or the
user is not a member:

```ts
// src/app/<route>/actions.ts
"use server";

import { refresh } from "next/cache";
import { hasPermission, requireActionSession } from "@/lib/session";

export type ArchiveResult = { ok: true } | { ok: false; error: string };

export async function archiveProject(
  projectId: unknown,
): Promise<ArchiveResult> {
  await requireActionSession();
  if (typeof projectId !== "string" || projectId.length === 0) {
    return { ok: false, error: "That project no longer exists." };
  }
  if (!(await hasPermission({ project: ["archive"] }))) {
    return {
      ok: false,
      error: "Your role in this organization doesn't allow that.",
    };
  }
  // Load the project by id *and* the active organization's id before
  // changing it, so a member of one organization cannot archive another's.
  refresh();
  return { ok: true };
}
```

In the UI, hide what the viewer cannot do:

```tsx
import { roleHasPermission } from "@/lib/permissions";

const canArchive = roleHasPermission(membership.role, { project: ["archive"] });
```

Tests to add, against the app's real `auth` instance on PGlite (mock
`@/lib/db` with `createTestDb()` and `next/headers` with the signed-in
user's headers from `createTestSession()`, as the organization actions test
does): signed out throws `UnauthorizedError`; a `member` gets the refusal and
nothing changes; an `admin` and an `owner` succeed; a user with another
organization active cannot reach this organization's project.

## Add a Better Auth plugin

Adding one of [Better Auth's plugins](https://www.better-auth.com/docs/plugins/)
(or a small plugin of your own). Check the plugin's page in the Better Auth
docs for every option you set; do not guess option names.

Files to touch:

- An options module, `src/lib/<name>-plugin.ts`, that returns the plugin's
  options (and holds any guard plugin that enforces app rules), so
  [`src/lib/auth.ts`](../src/lib/auth.ts) stays a list.
  [`src/lib/jwt-plugin.ts`](../src/lib/jwt-plugin.ts) is a short example.
  Rules the UI also needs (lengths, paths, messages) go in a pure
  `src/lib/<name>.ts` without `server-only` imports.
- [`src/lib/auth.ts`](../src/lib/auth.ts): add the plugin to `plugins` in
  `createAuth()`. Order matters: guard plugins go before the plugin they
  guard, `securityLogPlugin`, `lastLoginMethod` and `multiSession` stay
  after the plugins that create sessions, and `nextCookies()` stays last.
- [`src/lib/auth-client.ts`](../src/lib/auth-client.ts): add the matching
  client plugin, if the plugin has one, with the same options the server
  uses (read them from the shared module).
- The schema and a migration, if the plugin adds tables or fields (below).
- Rate limits for any new endpoint that signs in, sends email or checks a
  secret, in [`src/lib/rate-limit.ts`](../src/lib/rate-limit.ts).
- Docs: a row in the plugins table of the
  [architecture overview](./architecture.md#plugins), the feature list in
  the [README](../README.md), and a line in the layout section of
  [CLAUDE.md](../CLAUDE.md).

The options module and the wiring, as the `jwt` plugin does it:

```ts
// src/lib/jwt-plugin.ts
import type { JwtOptions } from "better-auth/plugins";

export function jwtPluginOptions({ baseURL }: { baseURL: string }) {
  return {
    // ...options from the Better Auth docs, built from env and shared rules
  } satisfies JwtOptions;
}

// src/lib/auth.ts, inside createAuth()
plugins: [
  // ...the plugins before it
  jwt(jwtPluginOptions({ baseURL: env.BETTER_AUTH_URL })),
  // ...securityLogPlugin(), lastLoginMethod(...), multiSession(...)
  nextCookies(),
],

// src/lib/auth-client.ts
plugins: [
  // ...
  jwtClient({ jwks: { jwksPath: JWKS_PATH } }),
],
```

Secrets and settings come from [`src/lib/env.ts`](../src/lib/env.ts) only.
A new variable goes into `env.ts`, into `.env.example` with a comment, and,
when the build needs it, into the placeholders in
[`.github/workflows/ci.yml`](../.github/workflows/ci.yml).

### Schema and migration

When the plugin adds tables or fields, generate them; never edit
`src/lib/db/schema/auth.ts` by hand.

1. The Better Auth CLI cannot load modules that import `server-only`.
   Remove the `import "server-only";` line from `src/lib/auth.ts`,
   `src/lib/env.ts`, `src/lib/db/index.ts` and `src/lib/mail/index.ts` for
   this run only.
2. Generate the auth schema:

   ```bash
   pnpm exec auth generate --config src/lib/auth.ts --output src/lib/db/schema/auth.ts --yes
   ```

3. Put the four `server-only` imports back.
4. Write the migration with `pnpm db:generate`, and commit it with the
   schema. It lands in `src/lib/db/migrations/` next to the others, such as
   `0010_jwks.sql`. Apply it locally with `pnpm db:migrate`.

Tests pick the migration up on their own: `createTestDb()` in
[`src/lib/db/test-utils.ts`](../src/lib/db/test-utils.ts) applies every
migration to a fresh PGlite database.

### Tests

Test the plugin through HTTP against the app's real `auth` instance, backed
by PGlite, the way
[`src/lib/access-token-session.test.ts`](../src/lib/access-token-session.test.ts)
does:

```ts
import { vi } from "vitest";
import { authHttp } from "@/lib/auth-http-test-utils";
import type { TestDb } from "@/lib/db/test-utils";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const testDb = vi.hoisted(() => ({ current: undefined as TestDb | undefined }));
vi.mock("@/lib/db", async () => {
  const { createTestDb } = await import("@/lib/db/test-utils");
  testDb.current = await createTestDb();
  return { db: testDb.current };
});

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "my-plugin-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { auth } = await import("@/lib/auth");
const http = authHttp(() => auth, BASE_URL);
```

Then sign users up with `createVerifiedUser()` or `createTestSession()`, call
the plugin's endpoints with `http.post()` / `http.get()`, and read emails
from the memory mailer with `linkSentTo()` or `codeSentTo()`. Never call a
real provider, a real mail service or the network; stub `fetch` when the
plugin would. If the plugin touches sign-in, sessions, permissions, tokens
or secrets, add tests that prove each protection: the signed-out answer,
the wrong role's 403, the rate limit's 429, and the cookie attributes in
`auth.session-cookies.test.ts`.
