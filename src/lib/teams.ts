import { roleHasPermission } from "@/lib/permissions";

/**
 * Teams inside an organization. Pure and free of server-only imports, so
 * the settings page, the team forms, the plugin hooks and the tests share
 * it.
 *
 * Teams are Better Auth's organization teams (`teams.enabled` in
 * `organization-plugin.ts`, `TEAMS_OPTIONS` below). An organization starts
 * with no teams; owners and admins create, rename and delete them and add
 * or remove members on `/settings/organizations` (`TeamManager`), through
 * `authClient.organization.createTeam`, `updateTeam`, `removeTeam`,
 * `addTeamMember` and `removeTeamMember`. Members see the teams they are
 * in (`getActiveOrganizationTeams()` in `session.ts`).
 *
 * Better Auth checks every request on the server: creating, renaming and
 * deleting a team need the `team` permissions (owners and admins), adding
 * someone needs `member: ["update"]` and removing someone
 * `member: ["delete"]`, which plain members do not have (403). A team is
 * looked up within the request's organization, and only members of that
 * organization can be added (400 `USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION`),
 * so a team never holds someone from another organization. Removing a
 * member from the organization removes them from its teams too, and
 * deleting a team leaves the organization's members as they are.
 *
 * Names are trimmed and 1 to `TEAM_NAME_MAX_LENGTH` characters; the
 * `beforeCreateTeam` / `beforeUpdateTeam` hooks in `organization-plugin.ts`
 * refuse anything else with 400 `INVALID_TEAM_NAME`, whoever sends it.
 */

/** Longest team name, after trimming. */
export const TEAM_NAME_MAX_LENGTH = 64;

/** Error code for a team name that breaks the rules (400). */
export const INVALID_TEAM_NAME = "INVALID_TEAM_NAME";

/**
 * Better Auth's `teams` options. No default team is made when an
 * organization is created, and the last team may be deleted, because teams
 * are optional groupings here, not a required part of an organization.
 */
export const TEAMS_OPTIONS = {
  enabled: true,
  defaultTeam: { enabled: false },
  allowRemovingAllTeams: true,
} as const;

/** The trimmed team name that is saved. */
export function normalizeTeamName(name: string): string {
  return name.trim();
}

/** Why a team name is refused, or `undefined` when it is fine. */
export function validateTeamName(name: unknown): string | undefined {
  if (typeof name !== "string") return "Enter a name for the team.";
  const trimmed = normalizeTeamName(name);
  if (trimmed === "") return "Enter a name for the team.";
  if (trimmed.length > TEAM_NAME_MAX_LENGTH) {
    return `Use at most ${TEAM_NAME_MAX_LENGTH} characters.`;
  }
  return undefined;
}

/**
 * True when someone with `role` may create, rename and delete teams and
 * change who is in them (owners and admins). For the UI only; Better Auth
 * checks the same permissions on the server.
 */
export function canManageTeams(role: string | null | undefined): boolean {
  return roleHasPermission(role, {
    team: ["create", "update", "delete"],
    member: ["update", "delete"],
  });
}

type TeamError = {
  code?: string | null;
  message?: string | null;
  status?: number;
};

const TEAM_ERROR_MESSAGES: Record<string, string> = {
  USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION:
    "That person is not a member of this organization.",
  USER_IS_NOT_A_MEMBER_OF_THE_TEAM: "That person is not in this team.",
  TEAM_NOT_FOUND: "This team no longer exists.",
  YOU_ARE_NOT_ALLOWED_TO_CREATE_TEAMS_IN_THIS_ORGANIZATION:
    "Only owners and admins can manage teams.",
  YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_TEAM:
    "Only owners and admins can manage teams.",
  YOU_ARE_NOT_ALLOWED_TO_DELETE_TEAMS_IN_THIS_ORGANIZATION:
    "Only owners and admins can manage teams.",
  YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_TEAM:
    "Only owners and admins can manage teams.",
  YOU_ARE_NOT_ALLOWED_TO_CREATE_A_NEW_TEAM_MEMBER:
    "Only owners and admins can manage teams.",
  YOU_ARE_NOT_ALLOWED_TO_REMOVE_A_TEAM_MEMBER:
    "Only owners and admins can manage teams.",
};

/** What the team forms show for a failed team request. */
export function teamErrorMessage(error: TeamError | null | undefined): string {
  if (error?.status === 429) {
    return "Too many attempts. Wait a moment and try again.";
  }
  if (error?.status === 401) {
    return "Your session has ended. Sign in again to manage teams.";
  }
  if (error?.code === INVALID_TEAM_NAME && error.message) return error.message;
  const known = error?.code ? TEAM_ERROR_MESSAGES[error.code] : undefined;
  return known ?? "Something went wrong. Please try again.";
}
