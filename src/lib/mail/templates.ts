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
