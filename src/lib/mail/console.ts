import type { Mailer, MailMessage } from "./types";

export type ConsoleMailerOptions = {
  /**
   * When true, only the recipient and subject are logged. Mail bodies carry
   * one-time links and tokens (verification, password reset), which must not
   * end up in production logs. Defaults to `NODE_ENV === "production"`.
   */
  production?: boolean;
  /** Where lines go; defaults to `console.info`. Tests pass a spy. */
  log?: (line: string) => void;
};

/**
 * Logs mail instead of sending it, so sign-up and reset links show up in the
 * dev server's terminal without any email provider. The default mailer.
 */
export function createConsoleMailer(
  options: ConsoleMailerOptions = {},
): Mailer {
  const production =
    options.production ?? process.env.NODE_ENV === "production";
  const log = options.log ?? ((line: string) => console.info(line));

  return {
    async send(message: MailMessage) {
      const header = `[mail] to=${message.to} subject=${JSON.stringify(message.subject)}`;
      if (production) {
        log(header);
        return;
      }
      log(`${header}\n${message.text}`);
    },
  };
}
