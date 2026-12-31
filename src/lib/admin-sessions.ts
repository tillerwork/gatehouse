import { formatSessionTime } from "@/lib/session-list";
import { describeUserAgent } from "@/lib/user-agent";

/**
 * A user's sessions as the admin user page (`/admin/users/<id>`) shows
 * them. Pure and free of server-only imports, so it is unit tested
 * directly; the page gets the sessions from `listUserSessionsForAdmin()` in
 * `admin-session.ts`, which has already dropped the tokens.
 */

/** One of a user's sessions, as the server hands it to the page. */
export type AdminUserSession = {
  id: string;
  userAgent: string | null;
  /** When the user signed in. */
  createdAt: Date;
  /** When the session was last extended (Better Auth's `updatedAt`). */
  updatedAt: Date;
  /** When the session ends unless it is extended again. */
  expiresAt: Date;
};

/** One row of the list. Everything is plain data for the client. */
export type AdminSessionRow = {
  id: string;
  /** Such as "Firefox on Windows" (see `describeUserAgent`). */
  device: string;
  /** ISO strings for `<time dateTime>`, and the same times for people. */
  createdAt: string;
  createdLabel: string;
  lastActiveAt: string;
  lastActiveLabel: string;
  expiresAt: string;
  expiresLabel: string;
};

/**
 * The rows for a user's unexpired sessions, most recently active first.
 * Expired sessions are left out: Better Auth no longer accepts them, even
 * if their row has not been cleaned up yet. Only the fields above are
 * copied, so nothing else a session record holds (its token above all)
 * reaches the page.
 */
export function toAdminSessionRows(
  sessions: readonly AdminUserSession[],
  now: Date = new Date(),
): AdminSessionRow[] {
  return sessions
    .filter((session) => session.expiresAt.getTime() > now.getTime())
    .sort(
      (a, b) =>
        b.updatedAt.getTime() - a.updatedAt.getTime() ||
        b.createdAt.getTime() - a.createdAt.getTime(),
    )
    .map((session) => ({
      id: session.id,
      device: describeUserAgent(session.userAgent).label,
      createdAt: session.createdAt.toISOString(),
      createdLabel: formatSessionTime(session.createdAt),
      lastActiveAt: session.updatedAt.toISOString(),
      lastActiveLabel: formatSessionTime(session.updatedAt),
      expiresAt: session.expiresAt.toISOString(),
      expiresLabel: formatSessionTime(session.expiresAt),
    }));
}

/** The line above the list, such as "Signed in on 2 devices." */
export function adminSessionsSummary(count: number): string {
  if (count === 0) return "Not signed in anywhere.";
  return count === 1
    ? "Signed in on 1 device."
    : `Signed in on ${count} devices.`;
}
