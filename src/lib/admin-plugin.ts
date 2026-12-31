import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware, isAPIError } from "better-auth/api";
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

/** Better Auth's endpoint that lists one user's sessions for an admin. */
export const LIST_USER_SESSIONS_PATH = "/admin/list-user-sessions";

/** The answer of `/admin/list-user-sessions`, as far as the guard needs. */
type SessionList = { sessions: Array<Record<string, unknown>> };

function isSessionList(value: unknown): value is SessionList {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as { sessions?: unknown }).sessions)
  );
}

/** The session list the endpoint answered with, or `null` on an error. */
async function returnedSessionList(returned: unknown) {
  if (!returned || isAPIError(returned)) return null;
  if (returned instanceof Response) {
    if (returned.status !== 200) return null;
    const json: unknown = await returned.clone().json();
    return isSessionList(json) ? json : null;
  }
  return isSessionList(returned) ? returned : null;
}

/**
 * Keeps session tokens out of `/admin/list-user-sessions`. Better Auth's
 * admin endpoint answers with whole session rows, tokens included, and a
 * token is what a session cookie carries: an admin who could read it would
 * hold the user's session, which is impersonation by another route (and
 * impersonation is off, see `adminPluginOptions`). This `after` hook
 * answers with the same sessions minus `token`, both over HTTP and for
 * `auth.api.listUserSessions` on the server. Refusals (401, 403) pass
 * through unchanged. It sits after `admin` in `createAuth`.
 */
export function adminSessionTokenGuardPlugin() {
  return {
    id: "gatehouse-admin-session-token-guard",
    hooks: {
      after: [
        {
          matcher: (ctx) => ctx.path === LIST_USER_SESSIONS_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            const list = await returnedSessionList(ctx.context.returned);
            if (!list) return;
            return ctx.json({
              ...list,
              sessions: list.sessions.map((session) =>
                Object.fromEntries(
                  Object.entries(session).filter(([key]) => key !== "token"),
                ),
              ),
            });
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
