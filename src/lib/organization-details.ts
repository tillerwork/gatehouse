import { errorMessageFor } from "@/lib/auth-validation";
import {
  organizationErrorMessage,
  type NewOrganizationValues,
} from "@/lib/organizations";
import { roleHasPermission } from "@/lib/permissions";

/**
 * Renaming an organization and changing its slug. Pure and free of
 * server-only imports, so the settings page, the form and the tests share
 * it.
 *
 * The flow: `/settings/organizations` shows `OrganizationDetailsForm` for
 * the active organization to roles with the `organization: ["update"]`
 * permission (`canEditOrganization`: owners and admins). The form checks
 * the name and slug with the same rules as creating one
 * (`validateNewOrganization` in `organizations.ts`), warns that links with
 * the old slug stop working when the slug changes (`SLUG_CHANGE_WARNING`),
 * and sends only what changed (`organizationDetailsChanges`) to Better
 * Auth's `authClient.organization.update` (`POST /organization/update`),
 * then re-renders the page.
 *
 * Better Auth checks the permission again (403
 * `YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_ORGANIZATION` for members, 400
 * `USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION` for anyone else) and refuses a
 * slug another organization has (400 `ORGANIZATION_SLUG_ALREADY_TAKEN`); the
 * `beforeUpdateOrganization` hook in `organization-plugin.ts` refuses a name
 * or slug that breaks the rules (400 `INVALID_ORGANIZATION`) and saves the
 * name trimmed.
 */

/** Better Auth's error code when the role lacks `organization: ["update"]`. */
export const NOT_ALLOWED_TO_UPDATE =
  "YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_ORGANIZATION";

/** Better Auth's error code when the user is not a member of it. */
export const NOT_A_MEMBER = "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION";

/** Shown under the slug field while the slug differs from the saved one. */
export const SLUG_CHANGE_WARNING =
  "Changing the slug breaks links that use the old one.";

/**
 * True when someone with `role` may rename the organization or change its
 * slug (owners and admins). For the UI only; Better Auth checks the
 * permission on the server.
 */
export function canEditOrganization(role: string | null | undefined): boolean {
  return roleHasPermission(role, { organization: ["update"] });
}

/** True when `slug` is a new, non-empty slug for the organization. */
export function slugWillChange(currentSlug: string, slug: string): boolean {
  return slug !== "" && slug !== currentSlug;
}

/**
 * The fields to send: the trimmed name and the slug, each only when it
 * differs from what is saved. An empty object means nothing changed.
 */
export function organizationDetailsChanges(
  current: NewOrganizationValues,
  values: NewOrganizationValues,
): Partial<NewOrganizationValues> {
  const changes: Partial<NewOrganizationValues> = {};
  const name = values.name.trim();
  if (name !== current.name) changes.name = name;
  if (values.slug !== current.slug) changes.slug = values.slug;
  return changes;
}

type UpdateError = {
  code?: string | null;
  message?: string | null;
  status?: number;
};

/** What the form shows for a failed `/organization/update` request. */
export function organizationDetailsErrorMessage(
  error: UpdateError | null | undefined,
): string {
  return errorMessageFor(error, {
    sessionEnded:
      "Your session has ended. Sign in again to change the organization.",
    codes: {
      [NOT_ALLOWED_TO_UPDATE]:
        "Only owners and admins can change this organization.",
      [NOT_A_MEMBER]: "You are no longer a member of this organization.",
    },
    fallback: organizationErrorMessage,
  });
}
