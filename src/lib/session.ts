import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import {
  ADMIN_PATH,
  type AdminPermissions,
  type AdminUserQuery,
  type AdminUserSession,
  listUsersQuery,
} from "@/lib/admin";
import { auth } from "@/lib/auth";
import { type DeviceAccount, toDeviceAccounts } from "@/lib/multi-session";
import type { OrganizationSummary } from "@/lib/organizations";
import { passkeyLabel } from "@/lib/passkey-plugin";
import {
  type AssignableRole,
  isOwner,
  OWNER_ROLE,
  type Permissions,
} from "@/lib/permissions";
import { SIGN_IN_PATH, signInRedirect } from "@/lib/route-protection";
import {
  isSecurityEventType,
  type SecurityEventType,
} from "@/lib/security-log";
import { unlinkDecision } from "@/lib/sign-in-methods";
import { canManageTeams } from "@/lib/teams";

/** The signed-in user and their session, as returned by Better Auth. */
export type Session = typeof auth.$Infer.Session;

/**
 * Returns the session for the current request, or `null` when nobody is
 * signed in or the session cookie is invalid or expired. Reads the incoming
 * request headers, so it works in server components, server actions and route
 * handlers. Using it opts the route into dynamic rendering.
 *
 * Wrapped in React `cache`, so several server components rendering the same
 * request share one lookup. Server actions and route handlers are not part
 * of a render pass, so there every call asks Better Auth again.
 */
export const getSession = cache(async (): Promise<Session | null> =>
  auth.api.getSession({ headers: await headers() }),
);

/**
 * One sign-in method linked to the signed-in user. Only what pages need:
 * tokens, scopes and the provider's own account id are left out on purpose.
 */
export type LinkedAccount = {
  /** `credential` for email and password, or the OAuth provider: `github`, `google`. */
  providerId: string;
  /** When it was linked. */
  createdAt: Date;
};

/**
 * The sign-in methods linked to the current request's user, or `[]` when
 * nobody is signed in. Better Auth looks them up for the session's own user
 * (`listUserAccounts`), so a request can never list someone else's accounts.
 *
 * Wrapped in React `cache` like `getSession`. Protected pages still call
 * `requireSession()` first; this does not redirect.
 */
export const getLinkedAccounts = cache(async (): Promise<LinkedAccount[]> => {
  const session = await getSession();
  if (!session) return [];
  const accounts = await auth.api.listUserAccounts({
    headers: await headers(),
  });
  return accounts.map(({ providerId, createdAt }) => ({
    providerId,
    createdAt: new Date(createdAt),
  }));
});

/**
 * One passkey of the signed-in user, as `/settings/security` shows it. The
 * credential id and public key are left out: pages only need a label.
 */
export type UserPasskey = {
  /** The passkey row's id; `authClient.passkey.deletePasskey` takes it. */
  id: string;
  /** The name the user gave it, else the authenticator's, else "Passkey". */
  label: string;
  /** When it was added, if known. */
  createdAt: Date | null;
  /** True when the authenticator syncs it to the user's other devices. */
  synced: boolean;
};

/**
 * The passkeys of the current request's user, oldest first, or `[]` when
 * nobody is signed in. Better Auth looks them up for the session's own user
 * (`listPasskeys`), so a request can never list someone else's.
 *
 * Wrapped in React `cache` like `getSession`. Protected pages still call
 * `requireSession()` first; this does not redirect.
 */
export const listPasskeys = cache(async (): Promise<UserPasskey[]> => {
  const session = await getSession();
  if (!session) return [];
  const passkeys = await auth.api.listPasskeys({ headers: await headers() });
  return passkeys
    .map((passkey) => ({
      id: passkey.id,
      label: passkeyLabel(passkey),
      createdAt: passkey.createdAt ? new Date(passkey.createdAt) : null,
      synced: passkey.backedUp === true,
    }))
    .sort(
      (a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0),
    );
});

/**
 * One entry of the signed-in user's security activity log, as
 * `/settings/security` shows it (see `security-log.ts`).
 */
export type SecurityEvent = {
  id: string;
  type: SecurityEventType;
  /** The sign-in method, provider or which sessions were ended, if any. */
  detail: string | null;
  /** The client IP of the request, if known. */
  ipAddress: string | null;
  /** A short device summary such as "Firefox on Windows", if known. */
  device: string | null;
  createdAt: Date;
};

/**
 * The current request's user's last `SECURITY_LOG_LIMIT` security events,
 * newest first, or `[]` when nobody is signed in. Better Auth's
 * `/security-events` endpoint (`security-log-plugin.ts`) looks them up for
 * the session's own user, so a request can never read someone else's log.
 *
 * Wrapped in React `cache` like `getSession`. Protected pages still call
 * `requireSession()` first; this does not redirect.
 */
export const listSecurityEvents = cache(async (): Promise<SecurityEvent[]> => {
  const session = await getSession();
  if (!session) return [];
  const rows = await auth.api.listSecurityEvents({ headers: await headers() });
  return rows.flatMap((row) =>
    isSecurityEventType(row.type)
      ? [
          {
            id: row.id,
            type: row.type,
            detail: row.detail,
            ipAddress: row.ipAddress,
            device: row.device,
            createdAt: new Date(row.createdAt),
          },
        ]
      : [],
  );
});

/**
 * One organization the signed-in user is a member of, as pages show it.
 * `active` marks the session's active organization.
 */
export type UserOrganization = OrganizationSummary & {
  createdAt: Date;
  active: boolean;
};

/**
 * The organizations the current request's user belongs to, oldest first, or
 * `[]` when nobody is signed in. Better Auth looks them up through the
 * session user's own memberships (`listOrganizations`), so a request can
 * never list an organization the user is not a member of.
 *
 * Wrapped in React `cache` like `getSession`. Protected pages still call
 * `requireSession()` first; this does not redirect.
 */
export const getOrganizations = cache(async (): Promise<UserOrganization[]> => {
  const session = await getSession();
  if (!session) return [];
  const organizations = await auth.api.listOrganizations({
    headers: await headers(),
  });
  const activeId = session.session.activeOrganizationId ?? null;
  return organizations
    .map(({ id, name, slug, createdAt }) => ({
      id,
      name,
      slug,
      createdAt: new Date(createdAt),
      active: id === activeId,
    }))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
});

/**
 * The signed-in user's membership in the session's active organization:
 * its id and the user's role there (such as `owner` or `admin,member`), or
 * `null` when nobody is signed in, no organization is active, or the user
 * is no longer a member of it. Better Auth reads the membership for the
 * session user only (`getActiveMemberRole`).
 *
 * Pages use it to decide what to show, such as the invite form; Better Auth
 * checks the role again when the action is sent.
 */
export const getActiveMembership = cache(
  async (): Promise<{ organizationId: string; role: string } | null> => {
    const session = await getSession();
    const organizationId = session?.session.activeOrganizationId;
    if (!session || !organizationId) return null;
    try {
      const { role } = await auth.api.getActiveMemberRole({
        headers: await headers(),
      });
      return role ? { organizationId, role } : null;
    } catch (error) {
      // No membership (left, removed) or no organization: nothing to show.
      const status = authErrorStatus(error);
      if (status !== undefined && status < 500) return null;
      throw error;
    }
  },
);

/**
 * True when the signed-in user's role in the organization (the active one
 * unless `organizationId` is given) grants every permission in
 * `permissions`, such as `{ member: ["delete"] }`. Better Auth decides it
 * (`hasPermission`) from the user's membership row and the roles in
 * `permissions.ts`. False when nobody is signed in, no organization is
 * active, or the user is not a member of it.
 *
 * Server actions call this before they change anything; Better Auth checks
 * the permission again inside the endpoint itself.
 */
export async function hasPermission(
  permissions: Permissions,
  organizationId?: string,
): Promise<boolean> {
  const session = await getSession();
  const targetOrganizationId =
    organizationId ?? session?.session.activeOrganizationId;
  if (!session || !targetOrganizationId) return false;
  try {
    const result = await auth.api.hasPermission({
      headers: await headers(),
      body: { permissions, organizationId: targetOrganizationId },
    });
    return result.success;
  } catch (error) {
    // Not a member, or no such organization: no permission.
    const status = authErrorStatus(error);
    if (status !== undefined && status < 500) return false;
    throw error;
  }
}

/** One member of the active organization, as the members list shows it. */
export type OrganizationMember = {
  /** The membership row's id; the member actions take it. */
  id: string;
  userId: string;
  name: string;
  email: string;
  /** Such as `owner` or `admin,member`. */
  role: string;
  /** When they joined. */
  createdAt: Date;
};

type MemberRow = {
  id: string;
  userId: string;
  role: string;
  createdAt: Date | string;
  user: { name: string; email: string };
};

function toOrganizationMember(row: MemberRow): OrganizationMember {
  return {
    id: row.id,
    userId: row.userId,
    name: row.user.name,
    email: row.user.email,
    role: row.role,
    createdAt: new Date(row.createdAt),
  };
}

/**
 * The members of the session's active organization, owners first and then
 * by join date, or `[]` when nobody is signed in, no organization is active
 * or the user is not a member of it. Every member may see this list (Better
 * Auth's `listMembers` checks the membership); emails of people outside the
 * organization are never returned.
 *
 * Wrapped in React `cache` like `getSession`.
 */
export const getActiveOrganizationMembers = cache(
  async (): Promise<OrganizationMember[]> => {
    const session = await getSession();
    const organizationId = session?.session.activeOrganizationId;
    if (!session || !organizationId) return [];
    let members: MemberRow[];
    try {
      ({ members } = await auth.api.listMembers({
        headers: await headers(),
        query: { organizationId },
      }));
    } catch (error) {
      const status = authErrorStatus(error);
      if (status !== undefined && status < 500) return [];
      throw error;
    }
    return members
      .map(toOrganizationMember)
      .sort(
        (a, b) =>
          Number(isOwner(b.role)) - Number(isOwner(a.role)) ||
          a.createdAt.getTime() - b.createdAt.getTime(),
      );
  },
);

/** A team of the active organization, with the members in it. */
export type OrganizationTeam = {
  id: string;
  name: string;
  createdAt: Date;
  /** Members of the organization who are in the team, by name. */
  members: Pick<OrganizationMember, "userId" | "name" | "email">[];
};

type TeamRow = { id: string; name: string; createdAt: Date | string };

/**
 * The active organization's teams, oldest first. Owners and admins
 * (`canManageTeams`) get every team; everyone else only the teams they are
 * in. Each team lists its members, built from `getActiveOrganizationMembers()`
 * and Better Auth's `listUserTeams` (managers may read anyone's teams with
 * `member: ["update"]`; others only their own). Empty when nobody is signed
 * in, no organization is active or the user is not a member of it.
 */
export const getActiveOrganizationTeams = cache(
  async (): Promise<OrganizationTeam[]> => {
    const session = await getSession();
    const organizationId = session?.session.activeOrganizationId;
    if (!session || !organizationId) return [];
    const [membership, members] = await Promise.all([
      getActiveMembership(),
      getActiveOrganizationMembers(),
    ]);
    if (!membership || membership.organizationId !== organizationId) return [];
    const requestHeaders = await headers();
    const manager = canManageTeams(membership.role);
    try {
      const people = manager
        ? members
        : members.filter((row) => row.userId === session.user.id);
      const teamsByPerson = await Promise.all(
        people.map(async (person) => ({
          person,
          teams: (await auth.api.listUserTeams({
            headers: requestHeaders,
            query: { organizationId, userId: person.userId },
          })) as TeamRow[],
        })),
      );
      const teams = new Map<string, OrganizationTeam>();
      const visible = manager
        ? ((await auth.api.listOrganizationTeams({
            headers: requestHeaders,
            query: { organizationId },
          })) as TeamRow[])
        : teamsByPerson.flatMap(({ teams: own }) => own);
      for (const row of visible) {
        teams.set(row.id, {
          id: row.id,
          name: row.name,
          createdAt: new Date(row.createdAt),
          members: [],
        });
      }
      if (!manager) {
        // Members may read who else is in their own teams.
        await Promise.all(
          [...teams.keys()].map(async (teamId) => {
            const rows = (await auth.api.listTeamMembers({
              headers: requestHeaders,
              query: { teamId },
            })) as { userId: string }[];
            const team = teams.get(teamId);
            for (const { userId } of rows) {
              const person = members.find((row) => row.userId === userId);
              if (team && person) team.members.push(person);
            }
          }),
        );
      } else {
        for (const { person, teams: own } of teamsByPerson) {
          for (const row of own) teams.get(row.id)?.members.push(person);
        }
      }
      return [...teams.values()]
        .map((team) => ({
          ...team,
          members: team.members.map(({ userId, name, email }) => ({
            userId,
            name,
            email,
          })),
        }))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    } catch (error) {
      const status = authErrorStatus(error);
      if (status !== undefined && status < 500) return [];
      throw error;
    }
  },
);

/**
 * What a change to a member did: `done`, or why it was refused.
 * - `no-organization`: no active organization, or the user is not in it.
 * - `not-found`: no member of the active organization has that id.
 * - `self`: the member is the user themselves (leaving is a separate step).
 * - `not-allowed`: the user's role does not allow it.
 * - `owner-protected`: the member is an owner and the user is not.
 * - `last-owner`: it would leave the organization without an owner.
 * - `already-owner`: ownership cannot move to someone who has it.
 */
export type MemberChangeOutcome =
  | "done"
  | "no-organization"
  | "not-found"
  | "self"
  | "not-allowed"
  | "owner-protected"
  | "last-owner"
  | "already-owner";

const MEMBER_ERROR_OUTCOMES: Record<string, MemberChangeOutcome> = {
  MEMBER_NOT_FOUND: "not-found",
  YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER: "not-allowed",
  YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER: "not-allowed",
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER: "last-owner",
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER: "last-owner",
  YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION: "no-organization",
  NO_ACTIVE_ORGANIZATION: "no-organization",
};

/** Turns a refusal from a member endpoint into an outcome, or rethrows. */
function memberErrorOutcome(error: unknown): MemberChangeOutcome {
  const code = authErrorCode(error);
  const outcome = code ? MEMBER_ERROR_OUTCOMES[code] : undefined;
  if (outcome) return outcome;
  const status = authErrorStatus(error);
  if (status === 401 || status === 403) return "not-allowed";
  throw error;
}

type MemberTarget = {
  requestHeaders: Headers;
  organizationId: string;
  viewer: OrganizationMember;
  target: OrganizationMember;
};

/**
 * Finds the user's own membership and the member `memberId` in the active
 * organization. The target is looked up only inside that organization, so
 * an id from another organization is `not-found` and is never touched.
 */
async function findMemberTarget(
  memberId: string,
): Promise<MemberTarget | MemberChangeOutcome> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  const organizationId = session.session.activeOrganizationId;
  if (!organizationId) return "no-organization";
  const requestHeaders = await headers();

  /** The active organization's member whose `field` is `value`, if any. */
  const findMember = async (field: "id" | "userId", value: string) => {
    const { members } = await auth.api.listMembers({
      headers: requestHeaders,
      query: { organizationId, filterField: field, filterValue: value },
    });
    return members[0] as MemberRow | undefined;
  };

  let viewerRow: MemberRow | undefined;
  let targetRow: MemberRow | undefined;
  try {
    [viewerRow, targetRow] = await Promise.all([
      findMember("userId", session.user.id),
      findMember("id", memberId),
    ]);
  } catch (error) {
    return memberErrorOutcome(error);
  }
  if (!viewerRow) return "no-organization";
  if (!targetRow) return "not-found";

  const viewer = toOrganizationMember(viewerRow);
  const target = toOrganizationMember(targetRow);
  if (target.id === viewer.id) return "self";
  return { requestHeaders, organizationId, viewer, target };
}

/**
 * Removes a member from the active organization. Throws
 * `UnauthorizedError` when nobody is signed in.
 *
 * Better Auth allows it to roles with `member: ["delete"]` (owners and
 * admins), lets only owners remove an owner, and never removes the last
 * owner. Users cannot remove themselves here.
 */
export async function removeOrganizationMember(
  memberId: string,
): Promise<MemberChangeOutcome> {
  const found = await findMemberTarget(memberId);
  if (typeof found === "string") return found;
  const { requestHeaders, organizationId, viewer, target } = found;
  if (isOwner(target.role) && !isOwner(viewer.role)) return "owner-protected";

  try {
    await auth.api.removeMember({
      headers: requestHeaders,
      body: { memberIdOrEmail: target.id, organizationId },
    });
  } catch (error) {
    return memberErrorOutcome(error);
  }
  return "done";
}

/**
 * Gives a member of the active organization the `member` or `admin` role.
 * Throws `UnauthorizedError` when nobody is signed in.
 *
 * Better Auth allows it to roles with `member: ["update"]` (owners and
 * admins) and lets only owners change an owner's role. The owner role
 * itself is never given here: see `transferOrganizationOwnership`.
 */
export async function changeMemberRole(
  memberId: string,
  role: AssignableRole,
): Promise<MemberChangeOutcome> {
  const found = await findMemberTarget(memberId);
  if (typeof found === "string") return found;
  const { requestHeaders, organizationId, viewer, target } = found;
  if (isOwner(target.role) && !isOwner(viewer.role)) return "owner-protected";

  try {
    await auth.api.updateMemberRole({
      headers: requestHeaders,
      body: { memberId: target.id, role, organizationId },
    });
  } catch (error) {
    return memberErrorOutcome(error);
  }
  return "done";
}

/**
 * Makes another member of the active organization its owner, and the
 * signed-in owner an admin. Throws `UnauthorizedError` when nobody is
 * signed in.
 *
 * Only owners may do this (the `ownership: ["transfer"]` permission, and
 * Better Auth's rule that only an owner gives the owner role). The new
 * owner is promoted first and the old one stepped down second, so if the
 * second step fails the organization has two owners, never none.
 */
export async function transferOrganizationOwnership(
  memberId: string,
): Promise<MemberChangeOutcome> {
  const found = await findMemberTarget(memberId);
  if (typeof found === "string") return found;
  const { requestHeaders, organizationId, viewer, target } = found;
  if (!isOwner(viewer.role)) return "not-allowed";
  if (isOwner(target.role)) return "already-owner";

  try {
    await auth.api.updateMemberRole({
      headers: requestHeaders,
      body: { memberId: target.id, role: OWNER_ROLE, organizationId },
    });
    await auth.api.updateMemberRole({
      headers: requestHeaders,
      body: { memberId: viewer.id, role: "admin", organizationId },
    });
  } catch (error) {
    return memberErrorOutcome(error);
  }
  return "done";
}

/** One invitation as the invitation page shows it to its recipient. */
export type InvitationDetails = {
  id: string;
  organizationName: string;
  organizationSlug: string;
  /** The invited role, such as `member` or `admin`. */
  role: string;
  /** The invited email, which is the signed-in user's. */
  email: string;
  /** Who sent it. */
  inviterEmail: string;
  expiresAt: Date;
};

/**
 * What `getInvitationForUser` found:
 * - `ok`: a pending, unexpired invitation for this user's email.
 * - `not-found`: no such invitation, or it expired, was declined, was
 *   accepted already or was cancelled. These look the same on purpose.
 * - `wrong-recipient`: it was sent to another email address.
 * - `unverified`: it is for this email, but the email is not verified yet.
 */
export type InvitationLookup =
  | { status: "ok"; invitation: InvitationDetails }
  | { status: "not-found" | "wrong-recipient" | "unverified" };

/**
 * Looks up an invitation for the signed-in user (Better Auth's
 * `getInvitation`, which only answers its recipient). Throws
 * `UnauthorizedError` when nobody is signed in.
 */
export async function getInvitationForUser(
  invitationId: string,
): Promise<InvitationLookup> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();

  let invitation;
  try {
    invitation = await auth.api.getInvitation({
      headers: await headers(),
      query: { id: invitationId },
    });
  } catch (error) {
    const code = authErrorCode(error);
    if (code === "YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION") {
      return { status: "wrong-recipient" };
    }
    if (code === "EMAIL_VERIFICATION_REQUIRED_FOR_INVITATION") {
      return { status: "unverified" };
    }
    if (authErrorStatus(error) === 400) return { status: "not-found" };
    throw error;
  }

  return {
    status: "ok",
    invitation: {
      id: invitation.id,
      organizationName: invitation.organizationName,
      organizationSlug: invitation.organizationSlug,
      role: invitation.role,
      email: invitation.email,
      inviterEmail: invitation.inviterEmail,
      expiresAt: new Date(invitation.expiresAt),
    },
  };
}

/**
 * What `unlinkProvider` did: `unlinked`, or why it refused. `not-fresh`
 * means Better Auth wants a recent sign-in before removing a sign-in method
 * (the session is older than its `freshAge`, one day by default).
 */
export type UnlinkOutcome =
  "unlinked" | "last-method" | "not-linked" | "not-fresh";

/** The `code` of a Better Auth `APIError`, or `undefined` for anything else. */
function authErrorCode(error: unknown): string | undefined {
  const code = (error as { body?: { code?: unknown } } | null)?.body?.code;
  return typeof code === "string" ? code : undefined;
}

/** The HTTP status of a Better Auth `APIError`, or `undefined` for other errors. */
function authErrorStatus(error: unknown): number | undefined {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === "number" ? status : undefined;
}

/**
 * Removes every account of `providerId` (such as `github`) from the signed-in
 * user, unless that would leave them no way to sign in (see
 * `unlinkDecision`). Throws `UnauthorizedError` when nobody is signed in.
 *
 * Better Auth looks the accounts up for the session's own user, so a request
 * can never remove someone else's account, and it refuses on its own to
 * unlink the last one. Callers still check that `providerId` is a provider
 * the user may manage.
 */
export async function unlinkProvider(
  providerId: string,
): Promise<UnlinkOutcome> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  const requestHeaders = await headers();

  const accounts = await auth.api.listUserAccounts({
    headers: requestHeaders,
  });
  const decision = unlinkDecision(accounts, providerId);
  if (decision !== "allowed") return decision;

  for (const account of accounts) {
    if (account.providerId !== providerId) continue;
    try {
      await auth.api.unlinkAccount({
        headers: requestHeaders,
        body: { accountId: account.id },
      });
    } catch (error) {
      const code = authErrorCode(error);
      if (code === "SESSION_NOT_FRESH") return "not-fresh";
      if (code === "FAILED_TO_UNLINK_LAST_ACCOUNT") return "last-method";
      throw error;
    }
  }
  return "unlinked";
}

/**
 * One signed-in session of the current user, as `/settings/sessions` shows
 * it. The session token is left out on purpose: it is what the session
 * cookie carries, so it never leaves the server.
 */
export type ActiveSession = {
  /** The session row's id; `revokeSessionById` takes it. */
  id: string;
  /** The browser's user agent when the session was made, if known. */
  userAgent: string | null;
  /** When the user signed in. */
  createdAt: Date;
  /** When the session was last extended (Better Auth's `updatedAt`). */
  updatedAt: Date;
  /** True for the session of the request itself ("this device"). */
  current: boolean;
};

/**
 * What `listActiveSessions` found. `not-fresh` means Better Auth wants a
 * recent sign-in (within the session's `freshAge`, one day) before it lists
 * where else the user is signed in.
 */
export type ActiveSessionsResult =
  { status: "ok"; sessions: ActiveSession[] } | { status: "not-fresh" };

/**
 * The signed-in user's unexpired sessions, this device first and then the
 * newest first. Throws `UnauthorizedError` when nobody is signed in.
 *
 * Better Auth lists only the session user's own sessions, so a request can
 * never see someone else's. Tokens stay on the server: see `ActiveSession`.
 */
export async function listActiveSessions(): Promise<ActiveSessionsResult> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();

  let sessions;
  try {
    sessions = await auth.api.listSessions({ headers: await headers() });
  } catch (error) {
    if (authErrorCode(error) === "SESSION_NOT_FRESH") {
      return { status: "not-fresh" };
    }
    throw error;
  }

  const currentToken = session.session.token;
  return {
    status: "ok",
    sessions: sessions
      .map((item) => ({
        id: item.id,
        userAgent: item.userAgent ?? null,
        createdAt: new Date(item.createdAt),
        updatedAt: new Date(item.updatedAt),
        current: item.token === currentToken,
      }))
      .sort(
        (a, b) =>
          Number(b.current) - Number(a.current) ||
          b.createdAt.getTime() - a.createdAt.getTime(),
      ),
  };
}

/**
 * What `revokeSessionById` did: `revoked`, or why it refused. `current`
 * means the id is this request's own session (signing out does that), and
 * `not-found` that no session of this user has the id.
 */
export type RevokeSessionOutcome =
  "revoked" | "current" | "not-found" | "not-fresh";

/**
 * Ends one of the signed-in user's other sessions: that device is signed
 * out on its next request. Throws `UnauthorizedError` when nobody is signed
 * in.
 *
 * The id is looked up among the user's own sessions (`listSessions`), so an
 * id from another user's session is `not-found` and is never revoked.
 * Better Auth checks the owner again before it deletes the session.
 */
export async function revokeSessionById(
  sessionId: string,
): Promise<RevokeSessionOutcome> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  const requestHeaders = await headers();

  let sessions;
  try {
    sessions = await auth.api.listSessions({ headers: requestHeaders });
  } catch (error) {
    if (authErrorCode(error) === "SESSION_NOT_FRESH") return "not-fresh";
    throw error;
  }

  const target = sessions.find((item) => item.id === sessionId);
  if (!target) return "not-found";
  if (target.token === session.session.token) return "current";

  await auth.api.revokeSession({
    headers: requestHeaders,
    body: { token: target.token },
  });
  return "revoked";
}

/**
 * Ends every session of the signed-in user except this one, so every other
 * device is signed out. Throws `UnauthorizedError` when nobody is signed in.
 */
export async function revokeOtherSessions(): Promise<void> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  await auth.api.revokeOtherSessions({ headers: await headers() });
}

/**
 * The accounts signed in in this browser (Better Auth's `multiSession`
 * device sessions), the current one first, without their tokens. Throws
 * `UnauthorizedError` when nobody is signed in.
 *
 * Better Auth reads them only from this browser's signed multi-session
 * cookies, so another browser's sessions never appear; expired sessions
 * and banned accounts are left out (see `toDeviceAccounts`).
 */
export async function listDeviceAccounts(): Promise<DeviceAccount[]> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  const items = await auth.api.listDeviceSessions({ headers: await headers() });
  return toDeviceAccounts(items, session.session.token);
}

/**
 * The token of this browser's device session with `sessionId`, or `null`
 * when the browser holds no such session. The id comes from the client, so
 * it is only ever looked up among this browser's own device sessions.
 */
async function deviceSessionToken(
  sessionId: string,
  requestHeaders: Headers,
): Promise<string | null> {
  const items = await auth.api.listDeviceSessions({ headers: requestHeaders });
  const live = toDeviceAccounts(items, "");
  if (!live.some((account) => account.sessionId === sessionId)) return null;
  return (
    items.find((item) => item.session.id === sessionId)?.session.token ?? null
  );
}

/**
 * What switching or signing out of a device account did: `done`, or
 * `not-found` when this browser holds no live session with that id.
 */
export type DeviceAccountOutcome = "done" | "not-found";

/**
 * Makes another account signed in in this browser the active one. Throws
 * `UnauthorizedError` when nobody is signed in. Better Auth sets the new
 * session cookie (through `nextCookies` in a server action) and accepts
 * only a session this browser holds a signed multi-session cookie for.
 */
export async function switchDeviceAccount(
  sessionId: string,
): Promise<DeviceAccountOutcome> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  const requestHeaders = await headers();

  const token = await deviceSessionToken(sessionId, requestHeaders);
  if (!token) return "not-found";
  try {
    await auth.api.setActiveSession({
      headers: requestHeaders,
      body: { sessionToken: token },
    });
  } catch (error) {
    if (authErrorStatus(error) === 401) return "not-found";
    throw error;
  }
  return "done";
}

/**
 * Signs out of one account signed in in this browser and ends that
 * session. For the current account, Better Auth switches to another one the
 * browser holds, or signs out completely when there is none. Throws
 * `UnauthorizedError` when nobody is signed in.
 */
export async function signOutDeviceAccount(
  sessionId: string,
): Promise<DeviceAccountOutcome> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  const requestHeaders = await headers();

  const token = await deviceSessionToken(sessionId, requestHeaders);
  if (!token) return "not-found";
  try {
    await auth.api.revokeDeviceSession({
      headers: requestHeaders,
      body: { sessionToken: token },
    });
  } catch (error) {
    if (authErrorStatus(error) === 401) return "not-found";
    throw error;
  }
  return "done";
}

/**
 * True when the signed-in user's app role (`user.role`, not an
 * organization role) grants every permission in `permissions`, such as
 * `{ user: ["ban"] }`. Better Auth decides it (`userHasPermission`) for the
 * session user from the roles in `admin.ts`. False when nobody is signed
 * in.
 *
 * The admin page and its server actions call this first; Better Auth checks
 * the permission again inside every admin endpoint.
 */
export async function hasAdminPermission(
  permissions: AdminPermissions,
): Promise<boolean> {
  const session = await getSession();
  if (!session) return false;
  try {
    const result = await auth.api.userHasPermission({
      headers: await headers(),
      body: { permissions },
    });
    return result.success;
  } catch (error) {
    const status = authErrorStatus(error);
    if (status !== undefined && status < 500) return false;
    throw error;
  }
}

/**
 * For the admin area's pages and layout: returns the session of a user
 * whose app role may list users (the `admin` role). Signed-out visitors are
 * sent to `/sign-in` (see `requireSession`); everyone else gets a 404, so
 * the admin area does not reveal that it exists.
 *
 * `redirect()` and `notFound()` work by throwing, so do not call this inside
 * a `try` block.
 */
export async function requireAdmin(
  options: RequireSessionOptions = { callbackURL: ADMIN_PATH },
): Promise<Session> {
  const session = await requireSession(options);
  if (!(await hasAdminPermission({ user: ["list"] }))) notFound();
  return session;
}

/** One user as the admin list shows them. Never holds tokens or passwords. */
export type AdminUser = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  /** App role, such as `user` or `admin`; `null` means the default `user`. */
  role: string | null;
  banned: boolean;
  banReason: string | null;
  banExpires: Date | null;
  createdAt: Date;
};

/** One page of users for the admin list, and how many match in all. */
export type AdminUserPage = { users: AdminUser[]; total: number };

type AdminUserRecord = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  createdAt: Date | string;
  role?: string | null;
  banned?: boolean | null;
  banReason?: string | null;
  banExpires?: Date | string | null;
};

function toAdminUser(user: AdminUserRecord): AdminUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    role: user.role ?? null,
    banned: user.banned ?? false,
    banReason: user.banReason ?? null,
    banExpires: user.banExpires ? new Date(user.banExpires) : null,
    createdAt: new Date(user.createdAt),
  };
}

/**
 * One page of users for `/admin`, newest first, searched as `query` says
 * (see `listUsersQuery`). Throws `UnauthorizedError` when nobody is signed
 * in; Better Auth's `listUsers` answers 403 to anyone without
 * `user: ["list"]`, which this rethrows.
 */
export async function listUsersForAdmin(
  query: AdminUserQuery,
): Promise<AdminUserPage> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  const result = await auth.api.listUsers({
    headers: await headers(),
    query: listUsersQuery(query),
  });
  return {
    users: (result.users as AdminUserRecord[]).map(toAdminUser),
    total: result.total,
  };
}

/**
 * What a ban, unban or "sign out everywhere" did: `done`, or why it was
 * refused.
 * - `not-found`: no user has that id.
 * - `self`: admins cannot ban themselves or sign themselves out from the
 *   admin area.
 * - `not-allowed`: the user's app role does not allow it.
 */
export type AdminUserChangeOutcome =
  "done" | "not-found" | "self" | "not-allowed";

/** Turns a refusal from an admin endpoint into an outcome, or rethrows. */
function adminErrorOutcome(error: unknown): AdminUserChangeOutcome {
  const code = authErrorCode(error);
  if (code === "USER_NOT_FOUND") return "not-found";
  if (code === "YOU_CANNOT_BAN_YOURSELF") return "self";
  const status = authErrorStatus(error);
  if (status === 401 || status === 403) return "not-allowed";
  throw error;
}

/**
 * Bans a user: Better Auth marks them banned with `reason`, deletes all of
 * their sessions and refuses new ones until the ban is lifted or, when
 * `expiresInSeconds` is given, until it expires (`null` never expires).
 * Throws `UnauthorizedError` when nobody is signed in.
 *
 * Better Auth allows it only to roles with `user: ["ban"]` and never lets
 * an admin ban themselves.
 */
export async function banUserAsAdmin(
  userId: string,
  reason: string,
  expiresInSeconds: number | null,
): Promise<AdminUserChangeOutcome> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  if (userId === session.user.id) return "self";
  try {
    await auth.api.banUser({
      headers: await headers(),
      body: {
        userId,
        banReason: reason,
        ...(expiresInSeconds === null
          ? {}
          : { banExpiresIn: expiresInSeconds }),
      },
    });
  } catch (error) {
    return adminErrorOutcome(error);
  }
  return "done";
}

/**
 * Lifts a user's ban so they can sign in again. Throws `UnauthorizedError`
 * when nobody is signed in. Better Auth allows it only to roles with
 * `user: ["ban"]`.
 */
export async function unbanUserAsAdmin(
  userId: string,
): Promise<AdminUserChangeOutcome> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  try {
    await auth.api.unbanUser({
      headers: await headers(),
      body: { userId },
    });
  } catch (error) {
    return adminErrorOutcome(error);
  }
  return "done";
}

/**
 * One user for their page in the admin area, or `null` when no user has
 * that id. Throws `UnauthorizedError` when nobody is signed in; Better
 * Auth's `getUser` answers 403 to anyone without `user: ["get"]`, which
 * this rethrows.
 */
export async function getUserForAdmin(
  userId: string,
): Promise<AdminUser | null> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  try {
    const user = await auth.api.getUser({
      headers: await headers(),
      query: { id: userId },
    });
    return toAdminUser(user as AdminUserRecord);
  } catch (error) {
    if (authErrorCode(error) === "USER_NOT_FOUND") return null;
    throw error;
  }
}

/**
 * A user's sessions for their admin page, as Better Auth's
 * `listUserSessions` returns them (expired ones included; see
 * `toAdminSessionRows()` in `admin.ts`). Never holds tokens: the
 * `adminSessionsGuardPlugin` takes them out of the answer, and only the
 * fields of `AdminUserSession` are kept. Throws `UnauthorizedError` when
 * nobody is signed in; Better Auth answers 403 to anyone without
 * `session: ["list"]`, which this rethrows.
 */
export async function listUserSessionsForAdmin(
  userId: string,
): Promise<AdminUserSession[]> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  const { sessions } = await auth.api.listUserSessions({
    headers: await headers(),
    body: { userId },
  });
  return sessions.map((item) => ({
    id: item.id,
    userAgent: item.userAgent ?? null,
    createdAt: new Date(item.createdAt),
    updatedAt: new Date(item.updatedAt),
    expiresAt: new Date(item.expiresAt),
  }));
}

/**
 * Signs a user out everywhere: Better Auth's `revokeUserSessions` deletes
 * every session they have, so each of their cookies stops working at once.
 * Unlike a ban, they can sign in again straight away (with their password,
 * a link or a passkey), which is the point for an account that may be
 * compromised. Throws `UnauthorizedError` when nobody is signed in.
 *
 * Refuses the admin's own account (`self`): ending their own sessions
 * belongs on `/settings/sessions`. Better Auth allows it only to roles with
 * `session: ["revoke"]`.
 */
export async function revokeUserSessionsAsAdmin(
  userId: string,
): Promise<AdminUserChangeOutcome> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  if (userId === session.user.id) return "self";
  try {
    await auth.api.getUser({ headers: await headers(), query: { id: userId } });
    await auth.api.revokeUserSessions({
      headers: await headers(),
      body: { userId },
    });
  } catch (error) {
    return adminErrorOutcome(error);
  }
  return "done";
}

export type RequireSessionOptions = {
  /**
   * Where to send the user after they sign in, such as `/settings`. Must be
   * a same-origin relative path; anything else is dropped and the redirect
   * goes to plain `/sign-in` (see `signInRedirect`).
   */
  callbackURL?: string;
};

/**
 * For server components (pages and layouts): returns the session, or
 * redirects to `/sign-in` when there is none. A missing, forged or expired
 * session cookie all count as "none", because Better Auth validates the
 * cookie against the database on every call.
 *
 * This is the real check that `src/proxy.ts` only approximates. Call it in
 * every protected page as well as its layout: layouts do not re-render on
 * client-side navigation, so a layout check alone is not enough.
 *
 * `redirect()` works by throwing, so do not call this inside a `try` block.
 */
export async function requireSession(
  options: RequireSessionOptions = {},
): Promise<Session> {
  const session = await getSession();
  if (!session) {
    redirect(
      options.callbackURL ? signInRedirect(options.callbackURL) : SIGN_IN_PATH,
    );
  }
  return session;
}

/** Thrown by `requireActionSession` when the request has no valid session. */
export class UnauthorizedError extends Error {
  readonly status = 401;

  constructor(message = "You must be signed in to do that.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

/**
 * For server actions: returns the session, or throws `UnauthorizedError`
 * when there is none. Actions are reachable by a direct POST from anywhere,
 * so every action that reads or changes a user's data must start with this
 * (or `requireSession` when a redirect is the better answer).
 */
export async function requireActionSession(): Promise<Session> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  return session;
}

/**
 * The 401 a route handler answers with when nobody is signed in. Marked
 * `no-store` so no cache keeps it for a later, signed-in request.
 */
export function unauthorizedResponse(): Response {
  return Response.json(
    { error: "Unauthorized" },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * For route handlers: wraps a handler so it runs only with a valid session,
 * which it gets as its first argument; without one the request gets
 * `unauthorizedResponse()` and the handler never runs. The other arguments
 * (the request and the route context) are passed through unchanged.
 *
 * ```ts
 * export const GET = withSession(async (session, request: Request) =>
 *   Response.json({ id: session.user.id }),
 * );
 * ```
 */
export function withSession<Args extends unknown[]>(
  handler: (session: Session, ...args: Args) => Response | Promise<Response>,
): (...args: Args) => Promise<Response> {
  return async (...args) => {
    const session = await getSession();
    if (!session) return unauthorizedResponse();
    return handler(session, ...args);
  };
}
