import type { Metadata } from "next";
import Link from "next/link";
import { CreateOrganizationForm } from "@/components/organizations/create-organization-form";
import { InviteMemberForm } from "@/components/organizations/invite-member-form";
import { OrganizationList } from "@/components/organizations/organization-list";
import { canInvite } from "@/lib/invitations";
import { ORGANIZATIONS_SETTINGS_PATH } from "@/lib/organizations";
import {
  getActiveMembership,
  getOrganizations,
  requireSession,
} from "@/lib/session";
import { siteConfig } from "@/lib/site";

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
 */
export default async function OrganizationsSettingsPage() {
  await requireSession({ callbackURL: ORGANIZATIONS_SETTINGS_PATH });
  const [organizations, membership] = await Promise.all([
    getOrganizations(),
    getActiveMembership(),
  ]);
  const active = organizations.find((org) => org.active);
  const inviteTo =
    active &&
    membership?.organizationId === active.id &&
    canInvite(membership.role)
      ? active
      : null;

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
      {inviteTo ? (
        <InviteMemberForm
          organizationId={inviteTo.id}
          organizationName={inviteTo.name}
        />
      ) : null}
      <CreateOrganizationForm />
    </div>
  );
}
