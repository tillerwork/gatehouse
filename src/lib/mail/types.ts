/** One email to send. `text` is required so every message has a plain part. */
export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html?: string;
};

/**
 * The one way the app sends email. Auth flows (verification, password reset,
 * invitations) call `mailer.send()` from `@/lib/mail` and never talk to a
 * provider directly, so swapping the provider touches one file.
 */
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/** The mailers `MAIL_PROVIDER` can select. */
export const mailProviders = ["console", "memory"] as const;

export type MailProvider = (typeof mailProviders)[number];
