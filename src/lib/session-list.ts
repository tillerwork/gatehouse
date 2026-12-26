import { describeUserAgent } from "@/lib/user-agent";

/**
 * Turns the user's sessions into what `/settings/sessions` shows. Pure and
 * free of server-only imports, so it is unit tested directly; the page gets
 * the sessions from `listActiveSessions()` in `session.ts`.
 */

/** Where the sessions list lives. */
export const SESSIONS_SETTINGS_PATH = "/settings/sessions";

/** One row of the sessions list. Everything is plain data for the client. */
export type SessionRow = {
  id: string;
  /** Such as "Firefox on Windows" (see `describeUserAgent`). */
  device: string;
  /** When the user signed in, as an ISO string for `<time dateTime>`. */
  createdAt: string;
  /** The same time for people, such as "Dec 26, 2026, 5:30 PM UTC". */
  createdLabel: string;
  /** True for the session of the request itself ("this device"). */
  current: boolean;
};

type SessionLike = {
  id: string;
  userAgent: string | null;
  createdAt: Date;
  current: boolean;
};

const timeFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

/**
 * A date as the sessions list shows it. Always in UTC and labelled so: the
 * page is rendered on the server, which does not know the viewer's zone.
 */
export function formatSessionTime(date: Date): string {
  return `${timeFormat.format(date)} UTC`;
}

/** The rows for the sessions list, in the order given. */
export function toSessionRows(sessions: readonly SessionLike[]): SessionRow[] {
  return sessions.map((session) => ({
    id: session.id,
    device: describeUserAgent(session.userAgent).label,
    createdAt: session.createdAt.toISOString(),
    createdLabel: formatSessionTime(session.createdAt),
    current: session.current,
  }));
}

/** The line under the page title. */
export function sessionsSummary(rows: readonly SessionRow[]): string {
  const others = rows.filter((row) => !row.current).length;
  if (others === 0) return "You are only signed in on this device.";
  return `You are signed in on this device and ${others} other ${
    others === 1 ? "session" : "sessions"
  }.`;
}
