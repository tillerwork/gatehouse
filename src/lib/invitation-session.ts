import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { auth } from "@/lib/auth";
import type { OrganizationInvitation } from "@/lib/pending-invitations";
import { getSession } from "@/lib/session";

/**
 * Server helpers for an organization's invitations, next to `session.ts`:
 * `/settings/organizations` lists the active organization's pending
 * invitations with `getActiveOrganizationInvitations()`. The rules for
 * what the list shows are in `pending-invitations.ts`.
 */

function errorStatus(error: unknown): number | undefined {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === "number" ? status : undefined;
}

/**
 * The invitations of the session's active organization, as Better Auth's
 * `listInvitations` returns them (every status; `toPendingInvitationRows()`
 * keeps the pending ones). `[]` when nobody is signed in, no organization
 * is active, or Better Auth refuses: it answers only members whose role may
 * invite (owners and admins; 403 for members and for anyone outside the
 * organization), and leaves out invitations for the owner role unless the
 * viewer is an owner.
 *
 * Wrapped in React `cache` like `getSession`. Protected pages still call
 * `requireSession()` first; this does not redirect.
 */
export const getActiveOrganizationInvitations = cache(
  async (): Promise<OrganizationInvitation[]> => {
    const session = await getSession();
    const organizationId = session?.session.activeOrganizationId;
    if (!session || !organizationId) return [];
    let invitations;
    try {
      invitations = await auth.api.listInvitations({
        headers: await headers(),
        query: { organizationId },
      });
    } catch (error) {
      const status = errorStatus(error);
      if (status !== undefined && status < 500) return [];
      throw error;
    }
    return invitations.map((invitation) => ({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      status: invitation.status,
      inviterId: invitation.inviterId,
      expiresAt: new Date(invitation.expiresAt),
      createdAt: new Date(invitation.createdAt),
    }));
  },
);
