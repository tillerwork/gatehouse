import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import type { admin } from "better-auth/plugins";
import { ADMIN_ROLE, adminAc, adminRoles, DEFAULT_APP_ROLE } from "@/lib/admin";

type AdminOptions = NonNullable<Parameters<typeof admin>[0]>;

/** What a banned user is told when they try to sign in. */
export const BANNED_USER_MESSAGE =
  "This account has been suspended. Contact support if you think this is a mistake.";

/**
 * Better Auth's `admin` plugin options. `auth.ts` passes them on.
 *
 * - Roles: `ac` and `roles` from `admin.ts`. New users get `user`; only
 *   `admin` counts as an admin role. The admin role lists, looks up and
 *   bans users and nothing else.
 * - Impersonation is off: no role has the `impersonate` or
 *   `impersonate-admins` permission, and `adminUserIds` (which would grant
 *   every permission, impersonation included) is left empty on purpose.
 * - Bans: Better Auth deletes the user's sessions when they are banned and
 *   refuses every new session (403 `BANNED_USER`, with
 *   `BANNED_USER_MESSAGE`) until an admin unbans them or the ban expires.
 *   A ban without an expiry lasts until it is lifted.
 */
export function adminPluginOptions() {
  return {
    ac: adminAc,
    roles: adminRoles,
    defaultRole: DEFAULT_APP_ROLE,
    adminRoles: [ADMIN_ROLE],
    adminUserIds: [],
    bannedUserMessage: BANNED_USER_MESSAGE,
  } satisfies AdminOptions;
}

/** Better Auth's endpoint that lists a user's sessions for an admin. */
export const ADMIN_LIST_USER_SESSIONS_PATH = "/admin/list-user-sessions";

/** A session without its token. */
function withoutToken(session: unknown): unknown {
  if (!session || typeof session !== "object") return session;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { token: _token, ...rest } = session as Record<string, unknown>;
  return rest;
}

/**
 * Takes the session tokens out of Better Auth's answer to
 * `/admin/list-user-sessions`. Better Auth returns each session row as it
 * is stored, token included; an admin only needs to see where a user is
 * signed in, and a token is a credential that should never leave the
 * server. Runs for HTTP requests and `auth.api.listUserSessions` alike.
 * Failed requests (403 and the like) pass through untouched.
 */
export const stripAdminSessionTokens = createAuthMiddleware(async (ctx) => {
  const returned = ctx.context.returned as { sessions?: unknown } | undefined;
  if (!returned || typeof returned !== "object") return;
  if (!Array.isArray(returned.sessions)) return;
  return ctx.json({
    ...returned,
    sessions: returned.sessions.map(withoutToken),
  });
});

/**
 * A small app plugin next to `admin` in `createAuth`: its `after` hook runs
 * `stripAdminSessionTokens` on `/admin/list-user-sessions`, so the admin
 * page (and anyone calling the endpoint) sees sessions without tokens.
 */
export function adminSessionsGuardPlugin() {
  return {
    id: "gatehouse-admin-sessions-guard",
    hooks: {
      after: [
        {
          matcher: (ctx) => ctx.path === ADMIN_LIST_USER_SESSIONS_PATH,
          handler: stripAdminSessionTokens,
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
