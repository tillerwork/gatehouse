import "server-only";
import { env } from "@/lib/env";
import { createConsoleMailer } from "./console";
import { createMemoryMailer } from "./memory";
import type { Mailer, MailProvider } from "./types";

export { createConsoleMailer } from "./console";
export { createMemoryMailer, type MemoryMailer } from "./memory";
export {
  mailProviders,
  type Mailer,
  type MailMessage,
  type MailProvider,
} from "./types";

/**
 * Builds the mailer for a `MAIL_PROVIDER` value.
 *
 * To send real email, add a provider here and to `mailProviders` in
 * `types.ts`, read its API key or SMTP settings through `env.ts`, and return
 * an object with the same `send()`. For example, with Resend:
 *
 *   case "resend": {
 *     const resend = new Resend(env.RESEND_API_KEY);
 *     return {
 *       async send({ to, subject, text, html }) {
 *         const { error } = await resend.emails.send({
 *           from: env.MAIL_FROM, to, subject, text, html,
 *         });
 *         if (error) throw new Error(`Resend: ${error.message}`);
 *       },
 *     };
 *   }
 *
 * SMTP works the same way with nodemailer's `createTransport(...).sendMail`.
 */
export function createMailer(provider: MailProvider): Mailer {
  switch (provider) {
    case "console":
      return createConsoleMailer();
    case "memory":
      return createMemoryMailer();
  }
}

/** The app's mailer, chosen by `MAIL_PROVIDER` (default `console`). */
export const mailer: Mailer = createMailer(env.MAIL_PROVIDER);
