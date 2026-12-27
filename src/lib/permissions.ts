import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultStatements,
  memberAc,
  ownerAc,
} from "better-auth/plugins/organization/access";

/**
 * Organization roles and permissions, in one place. Pure and free of
 * server-only imports: the auth server (`organization-plugin.ts`), the auth
 * client (`auth-client.ts`) and the UI all read them from here.
 *
 * Built with Better Auth's access-control helpers. The statements are Better
 * Auth's defaults (`organization`, `member`, `invitation`, `team`, `ac`) plus
 * one of our own, `ownership: ["transfer"]`, which only owners have.
 *
 * - `owner`: everything, including deleting the organization and handing
 *   ownership to another member. The creator of an organization is its
 *   owner (see `organizations.ts`).
 * - `admin`: manages members and invitations and updates the organization,
 *   but cannot delete it, transfer ownership or touch an owner.
 * - `member`: reads the organization; cannot invite, remove members or
 *   change roles.
 *
 * Better Auth checks these on every organization endpoint. On top of the
 * statements it has fixed rules about the owner role, which this app keeps:
 * only an owner can give someone the owner role, change an owner's role or
 * remove an owner, and an organization can never be left without an owner.
 *
 * Server code checks a permission with `hasPermission()` in `session.ts`;
 * the UI uses `roleHasPermission()` and `memberActions()` below only to hide
 * what the viewer cannot do. The server always checks again.
 */
export const statement = {
  ...defaultStatements,
  ownership: ["transfer"],
} as const;

export const ac = createAccessControl(statement);

export const owner = ac.newRole({
  ...ownerAc.statements,
  ownership: ["transfer"],
});

export const admin = ac.newRole({
  ...adminAc.statements,
});

export const member = ac.newRole({
  ...memberAc.statements,
});

/** The roles Better Auth's `organization` plugin and client are given. */
export const roles = { owner, admin, member };

export type OrganizationRole = keyof typeof roles;

/** The owner role (Better Auth's `creatorRole`). */
export const OWNER_ROLE = "owner" satisfies OrganizationRole;

/**
 * Roles that can be given from the members list. `owner` is not among
 * them: ownership moves only through "Transfer ownership", so it is never
 * handed out by a stray select.
 */
export const ASSIGNABLE_ROLES = ["member", "admin"] as const;

export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

/** A set of permissions to check, such as `{ member: ["delete"] }`. */
export type Permissions = {
  [Resource in keyof typeof statement]?: (typeof statement)[Resource][number][];
};

/**
 * The roles in a stored role string. Better Auth stores several roles as
 * `admin,member`; spaces and empty parts are ignored.
 */
export function parseRoles(role: string | null | undefined): string[] {
  if (!role) return [];
  return role
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

/** True when the role string includes `owner`. */
export function isOwner(role: string | null | undefined): boolean {
  return parseRoles(role).includes(OWNER_ROLE);
}

function isKnownRole(role: string): role is OrganizationRole {
  return Object.hasOwn(roles, role);
}

/**
 * True when any of the roles in `role` grants every permission asked for,
 * as Better Auth decides it for static roles. Unknown roles grant nothing.
 * For the UI only: server code uses `hasPermission()` in `session.ts`.
 */
export function roleHasPermission(
  role: string | null | undefined,
  permissions: Permissions,
): boolean {
  if (Object.keys(permissions).length === 0) return false;
  return parseRoles(role).some(
    (part) => isKnownRole(part) && roles[part].authorize(permissions).success,
  );
}

/** What the viewer may do to one member, for the members list. */
export type MemberActions = {
  /** Remove the member from the organization. */
  remove: boolean;
  /** Switch the member between `member` and `admin`. */
  changeRole: boolean;
  /** Make the member the owner (the viewer becomes an admin). */
  transferOwnership: boolean;
};

const NO_ACTIONS: MemberActions = {
  remove: false,
  changeRole: false,
  transferOwnership: false,
};

/**
 * What a viewer with `viewerRole` may do to a member with `targetRole`,
 * following the statements above and Better Auth's owner rules. Nobody acts
 * on their own row here; leaving an organization is a separate step.
 * Owners are only ever acted on by owners. The server checks all of this
 * again; this only decides which buttons to show.
 */
export function memberActions({
  viewerRole,
  targetRole,
  isSelf,
}: {
  viewerRole: string | null | undefined;
  targetRole: string;
  isSelf: boolean;
}): MemberActions {
  if (isSelf) return NO_ACTIONS;
  const viewerIsOwner = isOwner(viewerRole);
  if (isOwner(targetRole)) {
    return { ...NO_ACTIONS, remove: viewerIsOwner };
  }
  return {
    remove: roleHasPermission(viewerRole, { member: ["delete"] }),
    changeRole: roleHasPermission(viewerRole, { member: ["update"] }),
    transferOwnership: roleHasPermission(viewerRole, {
      ownership: ["transfer"],
    }),
  };
}
