import { roleLabel } from "@/lib/invitations";
import { roleHasPermission } from "@/lib/permissions";

/**
 * The pending invitations list on `/settings/organizations`. Pure and free
 * of server-only imports, so the page, the list component and the tests all
 * use it.
 *
 * The flow:
 * 1. The page asks Better Auth for the active organization's invitations
 *    (`getActiveOrganizationInvitations()` in `invitation-session.ts`, which calls
 *    `listInvitations`). Better Auth answers only members whose role has the
 *    `invitation: ["create"]` permission (owners and admins) and leaves out
 *    invitations for the owner role unless the viewer is an owner; anyone
 *    else gets 403 and the page shows nothing.
 * 2. `toPendingInvitationRows()` keeps the ones still `pending` (accepted,
 *    declined and cancelled ones are history), marks those past their
 *    expiry as expired, and names who sent each one from the members list.
 * 3. `PendingInvitationList` shows them with a Cancel button that asks for
 *    a second click, then calls `authClient.organization.cancelInvitation`.
 *    Better Auth checks the `invitation: ["cancel"]` permission in the
 *    invitation's own organization and marks it `canceled`, so the link in
 *    the email stops working. The page then re-renders without it.
 */

/**
 * True when a member with `role` may see and cancel the organization's
 * invitations: a role with both `invitation: ["create"]` (which Better Auth
 * requires to list them) and `invitation: ["cancel"]` in `permissions.ts`,
 * that is owners and admins. The UI uses it only to decide whether to show
 * the list; Better Auth checks both permissions again.
 */
export function canManageInvitations(role: string | null | undefined): boolean {
  return roleHasPermission(role, { invitation: ["create", "cancel"] });
}

/** An invitation as Better Auth's `listInvitations` returns it. */
export type OrganizationInvitation = {
  id: string;
  email: string;
  role: string;
  /** `pending`, `accepted`, `rejected` or `canceled`. */
  status: string;
  inviterId: string;
  expiresAt: Date;
  createdAt: Date;
};

/** Who an invitation came from, looked up among the organization's members. */
export type Inviter = { name: string; email: string };

/** One pending invitation as the list shows it. */
export type PendingInvitationRow = {
  id: string;
  email: string;
  /** The invited role as words, such as "Admin". */
  role: string;
  /** "Olive Owner (olive@example.com)", or a note when they have left. */
  invitedBy: string;
  /** Machine-readable expiry for `<time dateTime>`. */
  expiresAt: string;
  /** "Expires Jan 2, 2027, 3:00 PM UTC" or "Expired Jan 2, ...". */
  expires: string;
  expired: boolean;
};

/** Shown when the person who sent an invitation is no longer a member. */
export const FORMER_MEMBER_LABEL = "Someone no longer in the organization";

const expiryFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "UTC",
  timeZoneName: "short",
});

function inviterLabel(inviter: Inviter | undefined): string {
  if (!inviter) return FORMER_MEMBER_LABEL;
  return inviter.name.trim()
    ? `${inviter.name.trim()} (${inviter.email})`
    : inviter.email;
}

/**
 * The rows for the list: only `pending` invitations, newest first. One past
 * its `expiresAt` is shown as expired (Better Auth already refuses to accept
 * it) and can still be cancelled to clear it away. `inviters` maps a user id
 * to that member's name and email.
 */
export function toPendingInvitationRows(
  invitations: readonly OrganizationInvitation[],
  {
    inviters,
    now = new Date(),
  }: { inviters: ReadonlyMap<string, Inviter>; now?: Date },
): PendingInvitationRow[] {
  return invitations
    .filter((invitation) => invitation.status === "pending")
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map((invitation) => {
      const expired = invitation.expiresAt.getTime() <= now.getTime();
      const when = expiryFormat.format(invitation.expiresAt);
      return {
        id: invitation.id,
        email: invitation.email,
        role: roleLabel(invitation.role),
        invitedBy: inviterLabel(inviters.get(invitation.inviterId)),
        expiresAt: invitation.expiresAt.toISOString(),
        expires: `${expired ? "Expired" : "Expires"} ${when}`,
        expired,
      };
    });
}

type AuthClientError = {
  message?: string | null;
  status?: number;
  code?: string | null;
};

const CANCEL_INVITATION_ERROR_MESSAGES: Record<string, string> = {
  YOU_ARE_NOT_ALLOWED_TO_CANCEL_THIS_INVITATION:
    "Only owners and admins can cancel invitations.",
  INVITATION_NOT_FOUND:
    "That invitation no longer exists. It may have been answered already.",
  MEMBER_NOT_FOUND: "You are not a member of that organization.",
  ORGANIZATION_NOT_FOUND: "That organization no longer exists.",
};

/** Turns an error from `cancelInvitation` into a message for the UI. */
export function cancelInvitationErrorMessage(
  error: AuthClientError | null | undefined,
): string {
  if (error?.status === 429) {
    return "Too many attempts. Wait a moment and try again.";
  }
  const known = error?.code
    ? CANCEL_INVITATION_ERROR_MESSAGES[error.code]
    : undefined;
  return known ?? "Something went wrong. Please try again.";
}
