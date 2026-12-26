import { APIError } from "better-auth/api";
import type { organization } from "better-auth/plugins";
import {
  INVALID_ORGANIZATION,
  ORGANIZATION_CREATOR_ROLE,
  validateOrganizationName,
  validateOrganizationSlug,
} from "@/lib/organizations";

type OrganizationOptions = NonNullable<Parameters<typeof organization>[0]>;

/**
 * Refuses a name or slug that breaks the rules in `organizations.ts`.
 * Better Auth itself only requires both to be non-empty, so without this a
 * direct API call could save a slug like `../Admin` that the form would
 * never send. Fields that are not being changed (`undefined`) pass.
 */
function assertValidOrganization(data: { name?: unknown; slug?: unknown }) {
  const problems: string[] = [];
  if (data.name !== undefined) {
    const error =
      typeof data.name === "string"
        ? validateOrganizationName(data.name)
        : "Enter a name for the organization.";
    if (error) problems.push(`Name: ${error}`);
  }
  if (data.slug !== undefined) {
    const error =
      typeof data.slug === "string"
        ? validateOrganizationSlug(data.slug)
        : "Enter a slug for the organization.";
    if (error) problems.push(`Slug: ${error}`);
  }
  if (problems.length > 0) {
    throw new APIError("BAD_REQUEST", {
      code: INVALID_ORGANIZATION,
      message: problems.join(" "),
    });
  }
}

/**
 * Better Auth's `organization` plugin options. `auth.ts` passes them on.
 *
 * - The creator becomes the organization's `owner` (Better Auth's default,
 *   pinned here so it can't silently change).
 * - Names are trimmed and must be 1 to 64 characters; slugs must follow
 *   `validateOrganizationSlug`, on create and on update.
 * - Every other option keeps Better Auth's default for now. Invitations
 *   (and their emails) and custom roles come in later roadmap items.
 */
export function organizationPluginOptions() {
  return {
    creatorRole: ORGANIZATION_CREATOR_ROLE,
    organizationHooks: {
      async beforeCreateOrganization({ organization }) {
        assertValidOrganization(organization);
        return {
          data: { ...organization, name: organization.name?.trim() },
        };
      },
      async beforeUpdateOrganization({ organization }) {
        assertValidOrganization(organization);
        if (organization.name === undefined) return;
        return {
          data: { ...organization, name: organization.name.trim() },
        };
      },
    },
  } satisfies OrganizationOptions;
}
