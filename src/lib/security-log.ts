/**
 * The security activity log: what is recorded about a user's account and how
 * `/settings/security` describes it. Pure and free of server-only imports;
 * `security-log-plugin.ts` records the events and `listSecurityEvents()` in
 * `session.ts` reads them back.
 *
 * An event holds the user, its type, an optional short detail (the sign-in
 * method or the provider, never anything typed by the user), the time, the
 * client IP and a short device summary such as "Firefox on Windows" (not the
 * full user agent). Tokens, codes, passwords and email addresses are never
 * stored. Events are deleted with the account (the table's foreign key
 * cascades).
 */

import { formatSessionTime } from "@/lib/session-list";

/** How many events `/settings/security` shows, newest first. */
export const SECURITY_LOG_LIMIT = 50;

/** Every kind of event the log records. */
export const SECURITY_EVENT_TYPES = [
  "sign_in",
  "sign_out",
  "two_factor_failed",
  "password_changed",
  "password_reset",
  "email_changed",
  "two_factor_enabled",
  "two_factor_disabled",
  "backup_codes_generated",
  "session_revoked",
  "account_linked",
  "account_unlinked",
] as const;

export type SecurityEventType = (typeof SECURITY_EVENT_TYPES)[number];

/**
 * How a `sign_in` happened, stored as its `detail`. OAuth sign-ins store the
 * provider id instead (`github`, `google`).
 */
export const SIGN_IN_METHODS = {
  password: "with email and password",
  username: "with username and password",
  "magic-link": "with an email link",
  "email-otp": "with an emailed code",
  passkey: "with a passkey",
  "two-factor": "with password and authenticator code",
  "backup-code": "with password and backup code",
} as const;

export type SignInMethod = keyof typeof SIGN_IN_METHODS;

/** Which sessions a `session_revoked` event ended, stored as its `detail`. */
export const REVOKED_SESSIONS = {
  one: "Signed out another device",
  others: "Signed out all other devices",
  all: "Signed out everywhere",
} as const;

export type RevokedSessions = keyof typeof REVOKED_SESSIONS;

/** Display names of the sign-in providers the app knows. */
const PROVIDER_NAMES: Record<string, string> = {
  github: "GitHub",
  google: "Google",
};

/** Longest `detail` kept; longer or unexpected values are dropped. */
export const DETAIL_MAX_LENGTH = 32;

/** Longest device summary kept. */
export const DEVICE_MAX_LENGTH = 64;

export function isSecurityEventType(
  value: unknown,
): value is SecurityEventType {
  return (
    typeof value === "string" &&
    (SECURITY_EVENT_TYPES as readonly string[]).includes(value)
  );
}

/**
 * A `detail` as it may be stored: a short lower-case identifier such as
 * `password` or `github`, or `null` for anything else. Keeps free text (and
 * anything that could hold a secret) out of the log.
 */
export function normalizeDetail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (value.length > DETAIL_MAX_LENGTH) return null;
  return /^[a-z0-9][a-z0-9_-]*$/.test(value) ? value : null;
}

/** "GitHub" for `github`; an unknown provider id is shown as it is. */
export function providerName(providerId: string | null): string {
  if (!providerId) return "A sign-in method";
  return PROVIDER_NAMES[providerId] ?? providerId;
}

/** The sentence `/settings/security` shows for an event. */
export function securityEventLabel(
  type: SecurityEventType,
  detail: string | null,
): string {
  switch (type) {
    case "sign_in": {
      if (detail && detail in SIGN_IN_METHODS) {
        return `Signed in ${SIGN_IN_METHODS[detail as SignInMethod]}`;
      }
      return detail ? `Signed in with ${providerName(detail)}` : "Signed in";
    }
    case "sign_out":
      return "Signed out";
    case "two_factor_failed":
      return "Wrong two-factor code entered";
    case "password_changed":
      return "Password changed";
    case "password_reset":
      return "Password reset with an email link";
    case "email_changed":
      return "Email address changed";
    case "two_factor_enabled":
      return "Two-factor authentication turned on";
    case "two_factor_disabled":
      return "Two-factor authentication turned off";
    case "backup_codes_generated":
      return "New backup codes made";
    case "session_revoked":
      return detail && detail in REVOKED_SESSIONS
        ? REVOKED_SESSIONS[detail as RevokedSessions]
        : "Signed out a device";
    case "account_linked":
      return `${providerName(detail)} linked`;
    case "account_unlinked":
      return `${providerName(detail)} unlinked`;
  }
}

/** Event types that a user should look at twice if they did not do them. */
export function isWarningEvent(type: SecurityEventType): boolean {
  return type === "two_factor_failed" || type === "two_factor_disabled";
}

/** An event as `toSecurityActivityRows` takes it (see `listSecurityEvents`). */
export type SecurityEventLike = {
  id: string;
  type: SecurityEventType;
  detail: string | null;
  ipAddress: string | null;
  device: string | null;
  createdAt: Date;
};

/** One row of the activity list; the page builds these on the server. */
export type SecurityActivityRow = {
  id: string;
  label: string;
  /** ISO date for `<time dateTime>`. */
  at: string;
  /** "Dec 30, 2026, 2:00 PM UTC". */
  atLabel: string;
  /** "Firefox on Windows", or "Unknown device". */
  device: string;
  ipAddress: string | null;
  /** True for events worth a second look, such as a wrong two-factor code. */
  warning: boolean;
};

/** The rows for the activity list, in the order given. */
export function toSecurityActivityRows(
  events: readonly SecurityEventLike[],
): SecurityActivityRow[] {
  return events.map((event) => ({
    id: event.id,
    label: securityEventLabel(event.type, event.detail),
    at: event.createdAt.toISOString(),
    atLabel: formatSessionTime(event.createdAt),
    device: event.device ?? "Unknown device",
    ipAddress: event.ipAddress,
    warning: isWarningEvent(event.type),
  }));
}
