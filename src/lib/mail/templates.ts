import type { MailMessage } from "./types";

/** Escapes text for use inside HTML element content and quoted attributes. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export type VerificationEmailInput = {
  to: string;
  /** The user's display name; may be empty. Escaped in the HTML part. */
  name: string;
  /** The full verification link. */
  url: string;
  appName: string;
  /** How long the link is valid, in seconds; shown in the message. */
  expiresInSeconds: number;
};

function describeDuration(seconds: number): string {
  const hours = seconds / 3600;
  if (Number.isInteger(hours)) return hours === 1 ? "1 hour" : `${hours} hours`;
  const minutes = Math.round(seconds / 60);
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

/**
 * The "verify your email" message, with a plain-text part and an HTML part.
 * The user's name is the only user-controlled value in it, so it is escaped
 * in the HTML; the link is escaped too, as it sits inside an attribute.
 */
export function verificationEmail(input: VerificationEmailInput): MailMessage {
  const { to, name, url, appName, expiresInSeconds } = input;
  const greeting = name.trim() ? `Hi ${name.trim()},` : "Hi,";
  const validFor = describeDuration(expiresInSeconds);
  const subject = `Verify your email for ${appName}`;

  const text = [
    greeting,
    "",
    `Confirm your email address to finish setting up your ${appName} account:`,
    "",
    url,
    "",
    `The link works for ${validFor}. If you did not create an account, you can ignore this email.`,
  ].join("\n");

  const safeUrl = escapeHtml(url);
  const html = [
    `<p>${escapeHtml(greeting)}</p>`,
    `<p>Confirm your email address to finish setting up your ${escapeHtml(appName)} account:</p>`,
    `<p><a href="${safeUrl}">Verify email address</a></p>`,
    `<p>Or paste this link into your browser:<br>${safeUrl}</p>`,
    `<p>The link works for ${validFor}. If you did not create an account, you can ignore this email.</p>`,
  ].join("\n");

  return { to, subject, text, html };
}

export type ChangeEmailEmailInput = {
  /** The new address; the link goes there. */
  to: string;
  /** The user's display name; may be empty. Escaped in the HTML part. */
  name: string;
  /** The full change-email link. */
  url: string;
  appName: string;
  /** How long the link is valid, in seconds; shown in the message. */
  expiresInSeconds: number;
};

/**
 * The "confirm your new email address" message, sent to the new address
 * when a signed-in user asks to change theirs. It does not name the
 * account's current address: whoever reads this inbox may not be the person
 * who typed it. The name and the link are escaped in the HTML.
 */
export function changeEmailEmail(input: ChangeEmailEmailInput): MailMessage {
  const { to, name, url, appName, expiresInSeconds } = input;
  const greeting = name.trim() ? `Hi ${name.trim()},` : "Hi,";
  const validFor = describeDuration(expiresInSeconds);
  const subject = `Confirm your new email for ${appName}`;
  const ignore =
    "If you did not ask for this, you can ignore this email; nothing changes until the link is opened.";

  const text = [
    greeting,
    "",
    `Someone asked to use this address for their ${appName} account. Confirm the change here:`,
    "",
    url,
    "",
    `The link works for ${validFor}. Until it is opened, the account keeps its current email address.`,
    "",
    ignore,
  ].join("\n");

  const safeUrl = escapeHtml(url);
  const html = [
    `<p>${escapeHtml(greeting)}</p>`,
    `<p>Someone asked to use this address for their ${escapeHtml(appName)} account. Confirm the change here:</p>`,
    `<p><a href="${safeUrl}">Confirm new email address</a></p>`,
    `<p>Or paste this link into your browser:<br>${safeUrl}</p>`,
    `<p>The link works for ${validFor}. Until it is opened, the account keeps its current email address.</p>`,
    `<p>${ignore}</p>`,
  ].join("\n");

  return { to, subject, text, html };
}

export type PasswordResetEmailInput = {
  to: string;
  /** The user's display name; may be empty. Escaped in the HTML part. */
  name: string;
  /** The full reset link. */
  url: string;
  appName: string;
  /** How long the link is valid, in seconds; shown in the message. */
  expiresInSeconds: number;
};

/**
 * The "reset your password" message, with a plain-text part and an HTML
 * part. As in `verificationEmail`, the name and the link are escaped in the
 * HTML. It tells the user that opening the link signs out every device, and
 * that they can ignore the email if they did not ask for it.
 */
export function passwordResetEmail(
  input: PasswordResetEmailInput,
): MailMessage {
  const { to, name, url, appName, expiresInSeconds } = input;
  const greeting = name.trim() ? `Hi ${name.trim()},` : "Hi,";
  const validFor = describeDuration(expiresInSeconds);
  const subject = `Reset your ${appName} password`;
  const ignore =
    "If you did not ask for this, you can ignore this email; your password stays the same.";

  const text = [
    greeting,
    "",
    `Someone asked to reset the password for your ${appName} account. Choose a new password here:`,
    "",
    url,
    "",
    `The link works once, for ${validFor}. Setting a new password signs you out on every device.`,
    "",
    ignore,
  ].join("\n");

  const safeUrl = escapeHtml(url);
  const html = [
    `<p>${escapeHtml(greeting)}</p>`,
    `<p>Someone asked to reset the password for your ${escapeHtml(appName)} account. Choose a new password here:</p>`,
    `<p><a href="${safeUrl}">Reset password</a></p>`,
    `<p>Or paste this link into your browser:<br>${safeUrl}</p>`,
    `<p>The link works once, for ${validFor}. Setting a new password signs you out on every device.</p>`,
    `<p>${ignore}</p>`,
  ].join("\n");

  return { to, subject, text, html };
}

export type InvitationEmailInput = {
  to: string;
  /** Who sent the invitation: their name, or their email when it is empty. */
  inviterName: string;
  inviterEmail: string;
  /** The organization's name. Escaped in the HTML part. */
  organizationName: string;
  /** The invited role as words, such as "Admin". */
  roleLabel: string;
  /** The full link to `/invitations/<id>`. */
  url: string;
  appName: string;
  /** How long the invitation is valid, in seconds; shown in the message. */
  expiresInSeconds: number;
};

/**
 * The "you're invited to join an organization" message, with a plain-text
 * part and an HTML part. The inviter's name and email and the organization
 * name are chosen by users, so they are escaped in the HTML, as is the link.
 * Line breaks in the organization name are flattened in the subject. It
 * says which address the invitation is for, since only an account with that
 * verified email can accept it.
 */
export function invitationEmail(input: InvitationEmailInput): MailMessage {
  const {
    to,
    inviterName,
    inviterEmail,
    organizationName,
    roleLabel,
    url,
    appName,
    expiresInSeconds,
  } = input;
  const inviter = inviterName.trim()
    ? `${inviterName.trim()} (${inviterEmail})`
    : inviterEmail;
  const validFor = describeDuration(expiresInSeconds);
  // The name is user-chosen; a subject line must stay one line.
  const subject = `Join ${organizationName.replace(/\s+/g, " ").trim()} on ${appName}`;
  const howTo = `Sign in or create an account with ${to} to accept or decline it.`;
  const ignore =
    "If you were not expecting this, you can ignore this email; nothing changes until you accept.";

  const text = [
    "Hi,",
    "",
    `${inviter} invited you to join ${organizationName} on ${appName} as ${roleLabel}.`,
    "",
    url,
    "",
    `${howTo} The invitation works for ${validFor}.`,
    "",
    ignore,
  ].join("\n");

  const safeUrl = escapeHtml(url);
  const html = [
    "<p>Hi,</p>",
    `<p>${escapeHtml(inviter)} invited you to join <strong>${escapeHtml(organizationName)}</strong> on ${escapeHtml(appName)} as ${escapeHtml(roleLabel)}.</p>`,
    `<p><a href="${safeUrl}">View the invitation</a></p>`,
    `<p>Or paste this link into your browser:<br>${safeUrl}</p>`,
    `<p>${escapeHtml(howTo)} The invitation works for ${validFor}.</p>`,
    `<p>${ignore}</p>`,
  ].join("\n");

  return { to, subject, text, html };
}

export type MagicLinkEmailInput = {
  to: string;
  /** The user's display name; may be empty. Escaped in the HTML part. */
  name: string;
  /** The full sign-in link. */
  url: string;
  appName: string;
  /** How long the link is valid, in seconds; shown in the message. */
  expiresInSeconds: number;
};

/**
 * The "your sign-in link" message, sent when someone asks to sign in by
 * email. It says the link works once and for how long, and that anyone
 * with the link can open the account, so it should not be forwarded. The
 * name and the link are escaped in the HTML.
 */
export function magicLinkEmail(input: MagicLinkEmailInput): MailMessage {
  const { to, name, url, appName, expiresInSeconds } = input;
  const greeting = name.trim() ? `Hi ${name.trim()},` : "Hi,";
  const validFor = describeDuration(expiresInSeconds);
  const subject = `Your ${appName} sign-in link`;
  const ignore =
    "If you did not ask for this, you can ignore this email; nobody can sign in without the link.";

  const text = [
    greeting,
    "",
    `Someone asked to sign in to your ${appName} account with this email address. Sign in here:`,
    "",
    url,
    "",
    `The link works once, for ${validFor}. Anyone who has it can sign in as you, so do not forward it.`,
    "",
    ignore,
  ].join("\n");

  const safeUrl = escapeHtml(url);
  const html = [
    `<p>${escapeHtml(greeting)}</p>`,
    `<p>Someone asked to sign in to your ${escapeHtml(appName)} account with this email address. Sign in here:</p>`,
    `<p><a href="${safeUrl}">Sign in to ${escapeHtml(appName)}</a></p>`,
    `<p>Or paste this link into your browser:<br>${safeUrl}</p>`,
    `<p>The link works once, for ${validFor}. Anyone who has it can sign in as you, so do not forward it.</p>`,
    `<p>${ignore}</p>`,
  ].join("\n");

  return { to, subject, text, html };
}

export type MagicLinkUnavailableEmailInput = {
  to: string;
  /** The user's display name; may be empty. Escaped in the HTML part. */
  name: string;
  appName: string;
  /** Where to sign in with a password instead (the `/sign-in` page). */
  signInUrl: string;
};

/**
 * Sent instead of a sign-in link when the account has two-factor
 * authentication on: links do not ask for a code, so they are turned off for
 * it. The answer on the page is the same either way, so this email is how
 * the owner finds out. It holds no link that signs anyone in.
 */
export function magicLinkUnavailableEmail(
  input: MagicLinkUnavailableEmailInput,
): MailMessage {
  const { to, name, appName, signInUrl } = input;
  const greeting = name.trim() ? `Hi ${name.trim()},` : "Hi,";
  const subject = `Sign in to ${appName} with your password`;
  const reason = `Someone asked for a sign-in link for your ${appName} account. Your account uses two-factor authentication, so sign-in links are turned off for it.`;
  const instead = "Sign in with your password and your authentication code:";
  const ignore =
    "If you did not ask for this, you can ignore this email; nothing about your account changed.";

  const text = [
    greeting,
    "",
    reason,
    "",
    instead,
    "",
    signInUrl,
    "",
    ignore,
  ].join("\n");

  const safeUrl = escapeHtml(signInUrl);
  const html = [
    `<p>${escapeHtml(greeting)}</p>`,
    `<p>${escapeHtml(reason)}</p>`,
    `<p>${escapeHtml(instead)}</p>`,
    `<p><a href="${safeUrl}">Sign in</a></p>`,
    `<p>${ignore}</p>`,
  ].join("\n");

  return { to, subject, text, html };
}

export type SignInCodeEmailInput = {
  to: string;
  /** The user's display name; may be empty. Escaped in the HTML part. */
  name: string;
  /** The one-time code (digits only). */
  code: string;
  appName: string;
  /** How long the code is valid, in seconds; shown in the message. */
  expiresInSeconds: number;
};

/**
 * The "your sign-in code" message, sent when someone asks to sign in with
 * an emailed code. The code is only in the body, not the subject, so it
 * does not show on a locked phone's notifications. The message says the
 * code works once and for how long, and that nobody from the app asks for
 * it, so it should not be shared. The name is escaped in the HTML; the code
 * is digits only, but is escaped too.
 */
export function signInCodeEmail(input: SignInCodeEmailInput): MailMessage {
  const { to, name, code, appName, expiresInSeconds } = input;
  const greeting = name.trim() ? `Hi ${name.trim()},` : "Hi,";
  const validFor = describeDuration(expiresInSeconds);
  const subject = `Your ${appName} sign-in code`;
  const intro = `Someone asked to sign in to your ${appName} account with this email address. Enter this code on the sign-in page:`;
  const terms = `The code works once, for ${validFor}. Anyone who has it can sign in as you, and ${appName} will never ask you for it, so do not share it.`;
  const ignore =
    "If you did not ask for this, you can ignore this email; nobody can sign in without the code.";

  const text = [greeting, "", intro, "", code, "", terms, "", ignore].join(
    "\n",
  );

  const html = [
    `<p>${escapeHtml(greeting)}</p>`,
    `<p>${escapeHtml(intro)}</p>`,
    `<p style="font-size:24px;font-weight:600;letter-spacing:4px">${escapeHtml(code)}</p>`,
    `<p>${escapeHtml(terms)}</p>`,
    `<p>${ignore}</p>`,
  ].join("\n");

  return { to, subject, text, html };
}

export type SignInCodeUnavailableEmailInput = {
  to: string;
  /** The user's display name; may be empty. Escaped in the HTML part. */
  name: string;
  appName: string;
  /** Where to sign in with a password instead (the `/sign-in` page). */
  signInUrl: string;
};

/**
 * Sent instead of a sign-in code when the account has two-factor
 * authentication on: codes do not ask for the second factor, so they are
 * turned off for it. The answer on the page is the same either way, so this
 * email is how the owner finds out. It holds no code.
 */
export function signInCodeUnavailableEmail(
  input: SignInCodeUnavailableEmailInput,
): MailMessage {
  const { to, name, appName, signInUrl } = input;
  const greeting = name.trim() ? `Hi ${name.trim()},` : "Hi,";
  const subject = `Sign in to ${appName} with your password`;
  const reason = `Someone asked for a sign-in code for your ${appName} account. Your account uses two-factor authentication, so sign-in codes are turned off for it.`;
  const instead = "Sign in with your password and your authentication code:";
  const ignore =
    "If you did not ask for this, you can ignore this email; nothing about your account changed.";

  const text = [
    greeting,
    "",
    reason,
    "",
    instead,
    "",
    signInUrl,
    "",
    ignore,
  ].join("\n");

  const safeUrl = escapeHtml(signInUrl);
  const html = [
    `<p>${escapeHtml(greeting)}</p>`,
    `<p>${escapeHtml(reason)}</p>`,
    `<p>${escapeHtml(instead)}</p>`,
    `<p><a href="${safeUrl}">Sign in</a></p>`,
    `<p>${ignore}</p>`,
  ].join("\n");

  return { to, subject, text, html };
}
