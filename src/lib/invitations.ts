import { validateEmail } from "@/lib/auth-validation";

/**
 * Shared pieces of organization invitations. Pure and free of server-only
 * imports, so the invite form, the invitation page and the auth server all
 * use them.
 *
 * The flow:
 * 1. An owner or admin of the active organization invites someone by email
 *    with a role (`authClient.organization.inviteMember`, from the form on
 *    `/settings/organizations`). Better Auth checks the inviter's role (only
 *    owners and admins have the `invitation: ["create"]` permission), saves
 *    a pending invitation that expires after `INVITATION_TTL_SECONDS`, and
 *    calls `sendInvitationEmail`, which mails a link to
 *    `/invitations/<id>` (see `invitationURL`). Only an owner can invite
 *    another owner.
 * 2. The invitee opens the link. `/invitations` is protected, so a visitor
 *    who is signed out is sent to sign in (or sign up) first and comes back.
 * 3. The page shows the invitation only to a signed-in user whose verified
 *    email is the invited one (`requireEmailVerificationOnInvitation`), and
 *    offers Accept and Decline (`authClient.organization.acceptInvitation` /
 *    `rejectInvitation`). Accepting makes the user a member with the
 *    invited role and the organization their active one; an expired,
 *    declined or already used invitation is refused.
 */

/** Where an invitation is opened: `/invitations/<id>`. */
export const INVITATIONS_PATH = "/invitations";

/** How long an invitation can be accepted, in seconds: 48 hours. */
export const INVITATION_TTL_SECONDS = 48 * 60 * 60;

/**
 * Roles the invite form offers. Better Auth also lets an owner invite
 * another `owner`; that is left to the API on purpose, so ownership is
 * never handed out by a stray click.
 */
export const INVITABLE_ROLES = ["member", "admin"] as const;

export type InvitableRole = (typeof INVITABLE_ROLES)[number];

/** Roles whose members may invite people (Better Auth's defaults). */
export const INVITER_ROLES = ["owner", "admin"] as const;

/** Role names as the UI shows them. */
export const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
};

/** The role (or comma-separated roles) as words: `admin` becomes "Admin". */
export function roleLabel(role: string): string {
  return role
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => ROLE_LABELS[part] ?? part)
    .join(", ");
}

/**
 * True when a member with `role` may invite people. Better Auth stores
 * several roles as `admin,member`; any inviter role among them counts.
 * The UI uses this only to decide whether to show the form; Better Auth
 * checks the permission again on the server.
 */
export function canInvite(role: string | null | undefined): boolean {
  if (!role) return false;
  return role
    .split(",")
    .map((part) => part.trim())
    .some((part) => (INVITER_ROLES as readonly string[]).includes(part));
}

/** The path of one invitation, with the id escaped for the URL. */
export function invitationPath(id: string): string {
  return `${INVITATIONS_PATH}/${encodeURIComponent(id)}`;
}

/** The full link the invitation email carries, on the app's own origin. */
export function invitationURL(baseURL: string, id: string): string {
  return new URL(invitationPath(id), baseURL).toString();
}

export type InviteValues = { email: string; role: string };

export type InviteFieldErrors = Partial<Record<keyof InviteValues, string>>;

/** Checks an invitation before it is sent; the server checks again. */
export function validateInvite(values: InviteValues): InviteFieldErrors {
  const errors: InviteFieldErrors = {};
  const email = validateEmail(values.email);
  if (email) errors.email = email;
  if (!(INVITABLE_ROLES as readonly string[]).includes(values.role)) {
    errors.role = "Choose a role.";
  }
  return errors;
}

type AuthClientError = {
  message?: string | null;
  status?: number;
  code?: string | null;
};

const INVITATION_ERROR_MESSAGES: Record<string, string> = {
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION:
    "Only owners and admins can invite people to this organization.",
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE:
    "You are not allowed to invite someone with that role.",
  USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION:
    "That person is already a member of this organization.",
  USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION:
    "That person has already been invited. The invitation is still pending.",
  INVITATION_LIMIT_REACHED:
    "This organization has too many pending invitations.",
  INVALID_EMAIL: "Enter a valid email address, like name@example.com.",
  INVITATION_NOT_FOUND:
    "This invitation has expired or is no longer valid. Ask for a new one.",
  YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION:
    "This invitation was sent to a different email address.",
  EMAIL_VERIFICATION_REQUIRED_BEFORE_ACCEPTING_OR_REJECTING_INVITATION:
    "Verify your email address before answering this invitation.",
  ORGANIZATION_MEMBERSHIP_LIMIT_REACHED: "This organization is full.",
  ORGANIZATION_NOT_FOUND: "That organization no longer exists.",
  MEMBER_NOT_FOUND: "You are not a member of that organization.",
};

/** Turns an error from an invitation call into a message for the UI. */
export function invitationErrorMessage(
  error: AuthClientError | null | undefined,
): string {
  if (error?.status === 429) {
    return "Too many attempts. Wait a moment and try again.";
  }
  const known = error?.code ? INVITATION_ERROR_MESSAGES[error.code] : undefined;
  return known ?? "Something went wrong. Please try again.";
}
