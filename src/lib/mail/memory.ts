import type { Mailer, MailMessage } from "./types";

export type MemoryMailer = Mailer & {
  /** Every message sent so far, oldest first. */
  readonly messages: readonly MailMessage[];
  /** The most recent message, optionally only those sent to `to`. */
  latest(to?: string): MailMessage | undefined;
  /** Forgets all captured messages (call it in `beforeEach`). */
  clear(): void;
};

/**
 * Keeps sent mail in memory instead of delivering it. Tests use it to read
 * the verification or reset link a flow just "sent".
 */
export function createMemoryMailer(): MemoryMailer {
  const messages: MailMessage[] = [];

  return {
    get messages() {
      return messages;
    },
    async send(message) {
      messages.push({ ...message });
    },
    latest(to) {
      for (let i = messages.length - 1; i >= 0; i--) {
        if (to === undefined || messages[i].to === to) return messages[i];
      }
      return undefined;
    },
    clear() {
      messages.length = 0;
    },
  };
}
