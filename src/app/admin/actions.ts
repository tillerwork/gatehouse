"use server";

import { refresh } from "next/cache";
import { banDurationSeconds, validateBanReason } from "@/lib/admin";
import { revokeUserSessionsAsAdmin } from "@/lib/admin-session";
import {
  type AdminUserChangeOutcome,
  banUserAsAdmin,
  hasAdminPermission,
  requireActionSession,
  unbanUserAsAdmin,
} from "@/lib/session";

export type AdminActionResult = { ok: true } | { ok: false; error: string };

const refusals: Record<Exclude<AdminUserChangeOutcome, "done">, string> = {
  "not-found": "That user no longer exists.",
  self: "You can't ban yourself.",
  "not-allowed": "Only admins can do that.",
};

function refused(outcome: Exclude<AdminUserChangeOutcome, "done">) {
  return { ok: false as const, error: refusals[outcome] };
}

function isUserId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 255;
}

function done(outcome: AdminUserChangeOutcome): AdminActionResult {
  if (outcome !== "done") return refused(outcome);
  // Re-render the page so the list shows the new ban state.
  refresh();
  return { ok: true };
}

/**
 * Bans a user with a reason and an optional expiry (one of
 * `BAN_DURATIONS`). Server actions can be POSTed to directly, so the input
 * is untrusted: the session is checked first (signed out throws
 * `UnauthorizedError`), then the user's app role must have
 * `user: ["ban"]`, then the reason and duration are validated. Better Auth
 * checks the permission again, ends the banned user's sessions and refuses
 * to let an admin ban themselves.
 */
export async function banUser(
  userId: unknown,
  reason: unknown,
  duration: unknown,
): Promise<AdminActionResult> {
  await requireActionSession();
  if (!(await hasAdminPermission({ user: ["ban"] }))) {
    return refused("not-allowed");
  }
  if (!isUserId(userId)) return refused("not-found");
  const reasonError = validateBanReason(reason);
  if (reasonError) return { ok: false, error: reasonError };
  const seconds = banDurationSeconds(duration);
  if (seconds === undefined) {
    return { ok: false, error: "Choose how long the ban lasts." };
  }
  return done(await banUserAsAdmin(userId, (reason as string).trim(), seconds));
}

/**
 * Lifts a user's ban. Same checks as `banUser`: a session, then
 * `user: ["ban"]`; Better Auth checks the permission again.
 */
export async function unbanUser(userId: unknown): Promise<AdminActionResult> {
  await requireActionSession();
  if (!(await hasAdminPermission({ user: ["ban"] }))) {
    return refused("not-allowed");
  }
  if (!isUserId(userId)) return refused("not-found");
  return done(await unbanUserAsAdmin(userId));
}

/**
 * Signs a user out everywhere: every one of their sessions is ended, but
 * unlike a ban they may sign in again. Same pattern as `banUser`: a
 * session first (signed out throws `UnauthorizedError`), then the app role
 * must have `session: ["revoke"]`, then the id is checked. Better Auth
 * checks the permission again. Admins end their own sessions from
 * `/settings/sessions` instead.
 */
export async function revokeUserSessions(
  userId: unknown,
): Promise<AdminActionResult> {
  await requireActionSession();
  if (!(await hasAdminPermission({ session: ["revoke"] }))) {
    return refused("not-allowed");
  }
  if (!isUserId(userId)) return refused("not-found");
  const outcome = await revokeUserSessionsAsAdmin(userId);
  if (outcome === "self") {
    return {
      ok: false,
      error: "Sign out your own devices from your session settings.",
    };
  }
  return done(outcome);
}
