import { APIError } from "better-auth/api";
import type { organization } from "better-auth/plugins";
import {
  INVITATION_TTL_SECONDS,
  invitationURL,
  roleLabel,
} from "@/lib/invitations";
import { invitationEmail } from "@/lib/mail/templates";
import type { MailMessage } from "@/lib/mail/types";
import {
  INVALID_ORGANIZATION,
  ORGANIZATION_CREATOR_ROLE,
  validateOrganizationName,
  validateOrganizationSlug,
} from "@/lib/organizations";
import { ac, roles } from "@/lib/permissions";
import {
  INVALID_TEAM_NAME,
  TEAMS_OPTIONS,
  normalizeTeamName,
  validateTeamName,
} from "@/lib/teams";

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
 * Refuses a team name that breaks the rules in `teams.ts` and returns the
 * trimmed name. Better Auth itself accepts any string, so without this a
 * direct API call could save an empty or very long name.
 */
function assertValidTeamName(name: unknown): string {
  const error = validateTeamName(name);
  if (error) {
    throw new APIError("BAD_REQUEST", {
      code: INVALID_TEAM_NAME,
      message: error,
    });
  }
  return normalizeTeamName(name as string);
}

/** What the plugin needs from `auth.ts` to send invitation emails. */
export type OrganizationPluginDeps = {
  /** The app's origin; invitation links point at it. */
  baseURL: string;
  appName: string;
  /**
   * Sends an email without awaiting it and logs a failure with `kind` and
   * `refId` only (see `sendInBackground` in `auth.ts`).
   */
  sendEmail: (message: MailMessage, kind: string, refId: string) => void;
};

/**
 * Better Auth's `organization` plugin options. `auth.ts` passes them on.
 *
 * - The creator becomes the organization's `owner` (Better Auth's default,
 *   pinned here so it can't silently change).
 * - Names are trimmed and must be 1 to 64 characters; slugs must follow
 *   `validateOrganizationSlug`, on create and on update.
 * - Invitations: Better Auth lets only owners and admins invite (the
 *   `invitation: ["create"]` permission of its default roles) and only
 *   owners invite owners. An invitation expires after
 *   `INVITATION_TTL_SECONDS` (pinned to Better Auth's default of 48 hours)
 *   and is emailed with a link to `/invitations/<id>`. Accepting, declining
 *   or viewing one needs a session whose email is the invited one and is
 *   verified (`requireEmailVerificationOnInvitation`), so an unverified
 *   account that merely claims the address cannot take the invitation.
 *   The flow is described in `invitations.ts`.
 * - Roles and permissions: `ac` and `roles` from `permissions.ts` (owner,
 *   admin, member, plus the owner-only `ownership: ["transfer"]`). Better
 *   Auth checks them on every organization endpoint, together with its owner
 *   rules: only owners give the owner role, change an owner's role or remove
 *   an owner, and an organization always keeps at least one owner.
 * - Teams: on, with no default team and the last team removable
 *   (`TEAMS_OPTIONS`). Better Auth lets owners and admins manage them; team
 *   names follow `validateTeamName` on create and rename. See `teams.ts`.
 * - Deleting: only owners (`organization: ["delete"]`). Better Auth removes
 *   the members, invitations and organization; `afterDeleteOrganization`
 *   then clears `activeOrganizationId` on every session that still had it.
 *   The flow is described in `delete-organization.ts`.
 */
export function organizationPluginOptions(deps: OrganizationPluginDeps) {
  return {
    ac,
    roles,
    creatorRole: ORGANIZATION_CREATOR_ROLE,
    teams: TEAMS_OPTIONS,
    invitationExpiresIn: INVITATION_TTL_SECONDS,
    requireEmailVerificationOnInvitation: true,
    async sendInvitationEmail({ id, email, role, organization, inviter }) {
      const message = invitationEmail({
        to: email,
        inviterName: inviter.user.name,
        inviterEmail: inviter.user.email,
        organizationName: organization.name,
        roleLabel: roleLabel(role),
        url: invitationURL(deps.baseURL, id),
        appName: deps.appName,
        expiresInSeconds: INVITATION_TTL_SECONDS,
      });
      deps.sendEmail(message, "invitation", id);
    },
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
      async beforeCreateTeam({ team }) {
        return { data: { ...team, name: assertValidTeamName(team.name) } };
      },
      async beforeUpdateTeam({ updates }) {
        if (updates.name === undefined) return;
        return {
          data: { ...updates, name: assertValidTeamName(updates.name) },
        };
      },
      async afterDeleteOrganization({ organization }, ctx) {
        // Better Auth clears the active organization only on the session
        // that sent the delete request. Clear it everywhere else too (other
        // members, the owner's other devices), so no session keeps pointing
        // at an organization that no longer exists.
        if (!ctx) return;
        await ctx.context.adapter.updateMany({
          model: "session",
          where: [{ field: "activeOrganizationId", value: organization.id }],
          update: { activeOrganizationId: null },
        });
      },
    },
  } satisfies OrganizationOptions;
}
