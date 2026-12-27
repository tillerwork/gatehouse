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
