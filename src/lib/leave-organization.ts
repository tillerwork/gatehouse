import { isOwner } from "@/lib/permissions";

/**
 * Leaving an organization. Pure and free of server-only imports, so the
 * settings page, the leave button and the tests share it.
 *
 * The flow: `/settings/organizations` shows `LeaveOrganization` for the
 * active organization. After a confirmation step it calls Better Auth's
 * `authClient.organization.leave` (`POST /organization/leave`), which
 * deletes the user's own membership and, when the organization was the
 * session's active one, clears `activeOrganizationId`. The client then
 * refreshes the session and the server-rendered page, so the organization,
 * its members and the invite form disappear. Pages and member lists are
 * checked against the membership on the server (`getActiveMembership()`,
 * `getActiveOrganizationMembers()` in `session.ts`), so a session that
 * still points at the organization (another device) sees nothing either.
 *
 * Every member may leave, admins included. The last owner may not: Better
 * Auth refuses with 400 `YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER`
 * and nothing changes, so an organization always keeps an owner. The page
 * disables the button for them up front (`canLeaveOrganization`) and says
 * why: hand ownership to someone else first.
 */

/** Better Auth's error code when the only owner tries to leave. */
export const ONLY_OWNER_CANNOT_LEAVE =
  "YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER";

/** Better Auth's error code when the user is not a member of it (any more). */
export const MEMBER_NOT_FOUND = "MEMBER_NOT_FOUND";

/** Why the only owner cannot leave, and what to do instead. */
export const ONLY_OWNER_MESSAGE =
  "You are the only owner. Make another member an owner first, then you can leave.";

/**
 * True when someone with `role` may leave an organization that has
 * `ownerCount` owners: everyone but the last owner.
 */
export function canLeaveOrganization({
  role,
  ownerCount,
}: {
  role: string;
  ownerCount: number;
}): boolean {
  return !isOwner(role) || ownerCount > 1;
}

type LeaveError = {
  code?: string | null;
  message?: string | null;
  status?: number;
};

/** What the leave button shows for a failed `/organization/leave` request. */
export function leaveOrganizationErrorMessage(
  error: LeaveError | null | undefined,
): string {
  if (error?.status === 429) {
    return "Too many attempts. Wait a moment and try again.";
  }
  if (error?.status === 401) {
    return "Your session has ended. Sign in again to leave the organization.";
  }
  if (error?.code === ONLY_OWNER_CANNOT_LEAVE) return ONLY_OWNER_MESSAGE;
  if (error?.code === MEMBER_NOT_FOUND) {
    return "You are no longer a member of this organization.";
  }
  return "Something went wrong. Please try again.";
}
