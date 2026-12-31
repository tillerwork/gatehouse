import type { Metadata } from "next";
import Link from "next/link";
import { CreateOrganizationForm } from "@/components/organizations/create-organization-form";
import { DeleteOrganizationForm } from "@/components/organizations/delete-organization-form";
import { InviteMemberForm } from "@/components/organizations/invite-member-form";
import { LeaveOrganization } from "@/components/organizations/leave-organization";
import { MemberList } from "@/components/organizations/member-list";
import { OrganizationDetailsForm } from "@/components/organizations/organization-details-form";
import { OrganizationList } from "@/components/organizations/organization-list";
import { PendingInvitationList } from "@/components/organizations/pending-invitation-list";
import { TeamManager } from "@/components/organizations/team-manager";
import { canDeleteOrganization } from "@/lib/delete-organization";
import { getActiveOrganizationInvitations } from "@/lib/invitation-session";
import { canInvite } from "@/lib/invitations";
import { canLeaveOrganization } from "@/lib/leave-organization";
import { canEditOrganization } from "@/lib/organization-details";
import { ORGANIZATIONS_SETTINGS_PATH } from "@/lib/organizations";
import {
  canManageInvitations,
  toPendingInvitationRows,
} from "@/lib/pending-invitations";
import { isOwner, memberActions } from "@/lib/permissions";
import {
  getActiveMembership,
  getActiveOrganizationMembers,
  getActiveOrganizationTeams,
  getOrganizations,
  requireSession,
} from "@/lib/session";
import { siteConfig } from "@/lib/site";
import { canManageTeams } from "@/lib/teams";

export const metadata: Metadata = {
  title: `Organizations · ${siteConfig.name}`,
};

const linkClass =
  "rounded-sm text-sm font-medium text-zinc-900 underline focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:text-zinc-100";

/**
 * The user's organizations: the list (with the active one marked and a
 * Switch button on the others) and a form to create a new one. The creator
 * becomes the owner and the new organization the active one; see
 * `organizations.ts`. Owners and admins of the active organization also get
 * a form to invite people to it by email (see `invitations.ts`); Better Auth
 * checks the role again when the invitation is sent.
 *
 * Every member sees who is in the active organization. Owners and admins
 * can change members' roles and remove them, and owners can hand ownership
 * to someone else; the buttons follow `memberActions()` in
 * `permissions.ts`, and the server actions check the permission again.
 *
 * Every member can leave the active organization, except its only owner,
 * who has to hand ownership over first (see `leave-organization.ts`).
 *
 * Owners and admins manage the active organization's teams; members see
 * the teams they are in (see `teams.ts`).
 *
 * Owners and admins also see the active organization's pending invitations
 * and can cancel them (see `pending-invitations.ts`); Better Auth lists
 * them only for those roles and checks the role again on cancel.
 *
 * Owners and admins can rename the active organization and change its slug
 * (see `organization-details.ts`); Better Auth checks the role again.
 *
 * Owners also get a danger zone that deletes the active organization once
 * its slug is typed (see `delete-organization.ts`); Better Auth refuses
 * admins and members anyway.
 */
export default async function OrganizationsSettingsPage() {
  const session = await requireSession({
    callbackURL: ORGANIZATIONS_SETTINGS_PATH,
  });
  const [organizations, membership, members, teams, invitations] =
    await Promise.all([
      getOrganizations(),
      getActiveMembership(),
      getActiveOrganizationMembers(),
      getActiveOrganizationTeams(),
      getActiveOrganizationInvitations(),
    ]);
  const active = organizations.find((org) => org.active);
  const isActiveMember = !!active && membership?.organizationId === active.id;
  const inviteTo = isActiveMember && canInvite(membership.role) ? active : null;
  const memberRows = isActiveMember
    ? members.map(({ id, userId, name, email, role }) => {
        const isYou = userId === session.user.id;
        return {
          id,
          name,
          email,
          role,
          isYou,
          actions: memberActions({
            viewerRole: membership.role,
            targetRole: role,
            isSelf: isYou,
          }),
        };
      })
    : [];
  const canLeave =
    isActiveMember &&
    canLeaveOrganization({
      role: membership.role,
      ownerCount: members.filter((row) => isOwner(row.role)).length,
    });
  const invitationRows =
    isActiveMember && canManageInvitations(membership.role)
      ? toPendingInvitationRows(invitations, {
          inviters: new Map(
            members.map(({ userId, name, email }) => [userId, { name, email }]),
          ),
        })
      : null;
  const editable =
    isActiveMember && canEditOrganization(membership.role) ? active : null;
  const deletable =
    isActiveMember && canDeleteOrganization(membership.role) ? active : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href="/settings" className={linkClass}>
          Back to settings
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Organizations</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          You work in one organization at a time. Switch here or from the
          header.
        </p>
      </div>
      <OrganizationList
        organizations={organizations.map(({ id, name, slug, active }) => ({
          id,
          name,
          slug,
          active,
        }))}
      />
      {editable ? (
        <OrganizationDetailsForm
          // Start again from the saved values once the page re-renders.
          key={`${editable.id}:${editable.name}:${editable.slug}`}
          organizationId={editable.id}
          name={editable.name}
          slug={editable.slug}
        />
      ) : null}
      {active && memberRows.length > 0 ? (
        <MemberList organizationName={active.name} rows={memberRows} />
      ) : null}
      {active && isActiveMember ? (
        <TeamManager
          organizationId={active.id}
          organizationName={active.name}
          teams={teams.map(({ id, name, members: teamMembers }) => ({
            id,
            name,
            members: teamMembers,
          }))}
          people={members.map(({ userId, name, email }) => ({
            userId,
            name,
            email,
          }))}
          canManage={canManageTeams(membership.role)}
        />
      ) : null}
      {inviteTo ? (
        <InviteMemberForm
          organizationId={inviteTo.id}
          organizationName={inviteTo.name}
        />
      ) : null}
      {active && invitationRows ? (
        <PendingInvitationList
          organizationName={active.name}
          rows={invitationRows}
        />
      ) : null}
      {active && isActiveMember ? (
        <LeaveOrganization
          organizationId={active.id}
          organizationName={active.name}
          canLeave={canLeave}
        />
      ) : null}
      <CreateOrganizationForm />
      {deletable ? (
        <DeleteOrganizationForm
          organizationId={deletable.id}
          organizationName={deletable.name}
          organizationSlug={deletable.slug}
        />
      ) : null}
    </div>
  );
}
