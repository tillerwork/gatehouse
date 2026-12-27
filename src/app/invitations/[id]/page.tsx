import type { Metadata } from "next";
import Link from "next/link";
import { InvitationResponse } from "@/components/invitations/invitation-response";
import { invitationPath, roleLabel } from "@/lib/invitations";
import { getInvitationForUser, requireSession } from "@/lib/session";
import { formatSessionTime } from "@/lib/session-list";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: `Invitation · ${siteConfig.name}`,
};

const linkClass =
  "rounded-sm text-sm font-medium text-zinc-900 underline focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:text-zinc-100";

/**
 * One invitation to join an organization, opened from the invitation email.
 * Signed-out visitors are sent to sign in and back here. Better Auth shows
 * the invitation only to the signed-in user it was sent to, with a verified
 * email; anyone else learns nothing about it (not even the address it was
 * sent to). See `invitations.ts` for the flow.
 */
export default async function InvitationPage({
  params,
}: PageProps<"/invitations/[id]">) {
  const { id } = await params;
  const session = await requireSession({ callbackURL: invitationPath(id) });
  const lookup = await getInvitationForUser(id);
  const signedInAs = session.user.email;

  if (lookup.status === "ok") {
    const { invitation } = lookup;
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            Join {invitation.organizationName}
          </h1>
          <p className="text-zinc-600 dark:text-zinc-400">
            {invitation.inviterEmail} invited you ({invitation.email}) to join{" "}
            {invitation.organizationName} as {roleLabel(invitation.role)}. The
            invitation expires on{" "}
            <time dateTime={invitation.expiresAt.toISOString()}>
              {formatSessionTime(invitation.expiresAt)}
            </time>
            .
          </p>
        </div>
        <InvitationResponse
          invitationId={invitation.id}
          organizationName={invitation.organizationName}
        />
      </div>
    );
  }

  const content = {
    "not-found": {
      title: "This invitation is no longer valid",
      body: "It has expired, was already answered, or was cancelled. Ask the person who invited you to send a new one.",
    },
    "wrong-recipient": {
      title: "This invitation is for someone else",
      body: `You are signed in as ${signedInAs}, but the invitation was sent to another email address. Sign out and sign in with the address it was sent to.`,
    },
    unverified: {
      title: "Verify your email first",
      body: `Verify ${signedInAs} with the link we emailed you, then open the invitation again.`,
    },
  }[lookup.status];

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">{content.title}</h1>
      <p className="text-zinc-600 dark:text-zinc-400">{content.body}</p>
      <Link href="/dashboard" className={linkClass}>
        Go to your dashboard
      </Link>
    </div>
  );
}
