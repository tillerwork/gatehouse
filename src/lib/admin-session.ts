import "server-only";
import { headers } from "next/headers";
import type { AdminUserSession } from "@/lib/admin-sessions";
import { auth } from "@/lib/auth";
import {
  type AdminUser,
  type AdminUserChangeOutcome,
  getSession,
  UnauthorizedError,
} from "@/lib/session";

/**
 * Server helpers for one user in the admin area, next to `session.ts`:
 * `/admin/users/<id>` looks the user up with `getUserForAdmin()`, lists
 * their sessions with `listUserSessionsForAdmin()` and ends all of them
 * through the `revokeUserSessions` action, which calls
 * `revokeUserSessionsAsAdmin()`. Better Auth's admin endpoints check the
 * app role on every call (`user: ["get"]`, `session: ["list"]`,
 * `session: ["revoke"]`); the roles are in `admin.ts`.
 */

function errorStatus(error: unknown): number | undefined {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === "number" ? status : undefined;
}

function errorCode(error: unknown): string | undefined {
  const body = (error as { body?: { code?: unknown } } | null)?.body;
  return typeof body?.code === "string" ? body.code : undefined;
}

/** True for a refusal (4xx) from Better Auth, as opposed to a crash. */
function isRefusal(error: unknown): boolean {
  const status = errorStatus(error);
  return status !== undefined && status >= 400 && status < 500;
}

type UserRecord = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  createdAt: Date | string;
  role?: string | null;
  banned?: boolean | null;
  banReason?: string | null;
  banExpires?: Date | string | null;
};

/**
 * One user for the admin user page, or `null` when no user has the id or
 * the signed-in user's app role may not look users up (Better Auth's
 * `getUser` needs `user: ["get"]`). Throws `UnauthorizedError` when nobody
 * is signed in. Never holds tokens or passwords.
 */
export async function getUserForAdmin(
  userId: string,
): Promise<AdminUser | null> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  let user: UserRecord;
  try {
    user = (await auth.api.getUser({
      headers: await headers(),
      query: { id: userId },
    })) as UserRecord;
  } catch (error) {
    if (isRefusal(error)) return null;
    throw error;
  }
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    role: user.role ?? null,
    banned: user.banned ?? false,
    banReason: user.banReason ?? null,
    banExpires: user.banExpires ? new Date(user.banExpires) : null,
    createdAt: new Date(user.createdAt),
  };
}

/**
 * A user's sessions for the admin user page, without their tokens: only
 * the id, user agent and times are copied out of Better Auth's answer.
 * `null` when the signed-in user's app role may not list sessions (Better
 * Auth's `listUserSessions` needs `session: ["list"]`). Throws
 * `UnauthorizedError` when nobody is signed in. `toAdminSessionRows()` in
 * `admin-sessions.ts` drops expired ones and sorts them.
 */
export async function listUserSessionsForAdmin(
  userId: string,
): Promise<AdminUserSession[] | null> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  let result;
  try {
    result = await auth.api.listUserSessions({
      headers: await headers(),
      body: { userId },
    });
  } catch (error) {
    if (isRefusal(error)) return null;
    throw error;
  }
  return result.sessions.map((item) => ({
    id: item.id,
    userAgent: item.userAgent ?? null,
    createdAt: new Date(item.createdAt),
    updatedAt: new Date(item.updatedAt),
    expiresAt: new Date(item.expiresAt),
  }));
}

/**
 * Ends every session of a user, so they are signed out on every device on
 * their next request. Unlike a ban, they can sign in again straight away
 * (after a password reset, say). Throws `UnauthorizedError` when nobody is
 * signed in.
 *
 * - `self`: an admin's own sessions are ended from `/settings/sessions`,
 *   not here, so an admin cannot sign themselves out by mistake.
 * - `not-found`: no user has the id (looked up first, because Better Auth
 *   answers success for an unknown id).
 * - `not-allowed`: the app role lacks `user: ["get"]` or
 *   `session: ["revoke"]`; Better Auth checks both.
 */
export async function revokeUserSessionsAsAdmin(
  userId: string,
): Promise<AdminUserChangeOutcome> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  if (userId === session.user.id) return "self";
  const requestHeaders = await headers();
  try {
    await auth.api.getUser({ headers: requestHeaders, query: { id: userId } });
    await auth.api.revokeUserSessions({
      headers: requestHeaders,
      body: { userId },
    });
  } catch (error) {
    if (errorCode(error) === "USER_NOT_FOUND") return "not-found";
    const status = errorStatus(error);
    if (status === 404) return "not-found";
    if (status === 401 || status === 403) return "not-allowed";
    throw error;
  }
  return "done";
}
