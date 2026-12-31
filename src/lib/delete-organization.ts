import { roleHasPermission } from "@/lib/permissions";

/**
 * Deleting an organization. Pure and free of server-only imports, so the
 * settings page, the danger zone form and the tests share it.
 *
 * The flow: `/settings/organizations` shows `DeleteOrganizationForm` for
 * the active organization, to owners only (`canDeleteOrganization`, the
 * `organization: ["delete"]` permission in `permissions.ts`). The owner
 * types the organization's slug to confirm (`slugConfirmationMatches`);
 * until it matches, the button stays disabled and nothing is sent. The form
 * then calls Better Auth's `authClient.organization.delete`
 * (`POST /organization/delete`), and re-renders the page.
 *
 * Better Auth checks the permission again (403
 * `YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_ORGANIZATION` for admins and members,
 * 400 `USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION` for anyone else), then
 * deletes the members, the invitations and the organization in one
 * transaction and clears the active organization of the session that sent
 * the request. Other sessions that had it active (other members, other
 * devices) are cleared by the `afterDeleteOrganization` hook in
 * `organization-plugin.ts`, so no session is left pointing at an
 * organization that no longer exists.
 */

/** Better Auth's error code when the role lacks `organization: ["delete"]`. */
export const NOT_ALLOWED_TO_DELETE =
  "YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_ORGANIZATION";

/** Better Auth's error code when the user is not a member of it. */
export const NOT_A_MEMBER = "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION";

/**
 * True when someone with `role` may delete the organization (owners). For
 * the UI only; Better Auth checks the permission on the server.
 */
export function canDeleteOrganization(
  role: string | null | undefined,
): boolean {
  return roleHasPermission(role, { organization: ["delete"] });
}

/**
 * True when the typed confirmation is the organization's slug. Surrounding
 * spaces are ignored (pasting often adds one); anything else, case included,
 * must match exactly, because slugs are stored in lower case.
 */
export function slugConfirmationMatches(typed: string, slug: string): boolean {
  return slug !== "" && typed.trim() === slug;
}

type DeleteError = {
  code?: string | null;
  message?: string | null;
  status?: number;
};

/** What the danger zone shows for a failed `/organization/delete` request. */
export function deleteOrganizationErrorMessage(
  error: DeleteError | null | undefined,
): string {
  if (error?.status === 429) {
    return "Too many attempts. Wait a moment and try again.";
  }
  if (error?.status === 401) {
    return "Your session has ended. Sign in again to delete the organization.";
  }
  if (error?.code === NOT_ALLOWED_TO_DELETE) {
    return "Only an owner can delete this organization.";
  }
  if (error?.code === NOT_A_MEMBER) {
    return "You are no longer a member of this organization.";
  }
  return "Something went wrong. Please try again.";
}
