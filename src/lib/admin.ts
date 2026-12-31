import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/admin/access";
import { parseRoles } from "@/lib/permissions";
import { describeUserAgent } from "@/lib/user-agent";

/**
 * The app-level admin area, in one place. Pure and free of server-only
 * imports: the auth server (`admin-plugin.ts`), the auth client
 * (`auth-client.ts`), the `/admin` page and its actions all read it.
 *
 * App roles live on the user (`user.role`) and are separate from
 * organization roles (`member.role`, see `permissions.ts`): an organization
 * admin is not an app admin.
 *
 * - `user`: every new account. No admin permissions at all.
 * - `admin`: may list and search users, look one up, and ban or unban them
 *   (`user: ["list", "get", "ban"]`), and list a user's sessions and sign
 *   them out everywhere (`session: ["list", "revoke"]`, for an account that
 *   may be compromised but should not be banned). Nothing else: an admin
 *   cannot create, delete or edit users, change roles, set passwords,
 *   delete session rows (`session: ["delete"]`) or impersonate anyone.
 *   Impersonation is left off on purpose: the role has neither
 *   `impersonate` nor `impersonate-admins`, so Better Auth refuses
 *   `/admin/impersonate-user` for every role.
 *
 * Banning a user ends all of their sessions, and Better Auth refuses to
 * create a new one for them (sign-in answers 403 `BANNED_USER`) until the
 * ban is lifted or expires. Admins cannot ban themselves.
 *
 * Nobody becomes an admin through the app, and admins cannot change roles.
 * Make one by setting the user's `role` to `admin` in the database (see
 * the README).
 */
export const adminStatement = defaultStatements;

export const adminAc = createAccessControl(adminStatement);

export const appAdmin = adminAc.newRole({
  user: ["list", "get", "ban"],
  session: ["list", "revoke"],
});

export const appUser = adminAc.newRole({
  user: [],
  session: [],
});

/** The roles Better Auth's `admin` plugin and client are given. */
export const adminRoles = { admin: appAdmin, user: appUser };

export type AppRole = keyof typeof adminRoles;

/** A set of app-level permissions to check, such as `{ user: ["ban"] }`. */
export type AdminPermissions = {
  [
    Resource in keyof typeof adminStatement
  ]?: (typeof adminStatement)[Resource][number][];
};

/** The role that may open `/admin`. */
export const ADMIN_ROLE = "admin" satisfies AppRole;

/** The role every new user gets. */
export const DEFAULT_APP_ROLE = "user" satisfies AppRole;

/** The admin area. */
export const ADMIN_PATH = "/admin";

/** One user's page in the admin area: `/admin/users/<id>`. */
export function adminUserPath(userId: string): string {
  return `${ADMIN_PATH}/users/${encodeURIComponent(userId)}`;
}

/** How many users one page of the admin list shows. */
export const ADMIN_PAGE_SIZE = 20;

/** The longest search text the list accepts. Longer input is cut. */
export const MAX_SEARCH_LENGTH = 100;

/** The longest ban reason an admin can give. */
export const MAX_BAN_REASON_LENGTH = 200;

/**
 * True when the stored role string includes `admin`. For the UI only (such
 * as the "Admin" link in the user menu); the server asks Better Auth
 * (`hasAdminPermission()` in `session.ts`).
 */
export function isAppAdmin(role: string | null | undefined): boolean {
  return parseRoles(role).includes(ADMIN_ROLE);
}

/** The fields the list can be searched by. */
export const SEARCH_FIELDS = ["email", "name"] as const;

export type SearchField = (typeof SEARCH_FIELDS)[number];

/** What the admin list shows, read from the page's query string. */
export type AdminUserQuery = {
  /** Trimmed search text; `""` lists everyone. */
  search: string;
  field: SearchField;
  /** 1-based page number. */
  page: number;
};

type QueryValue = string | string[] | undefined;

function firstValue(value: QueryValue): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/**
 * Reads `?q=`, `?field=` and `?page=` from the URL. Anything odd falls back
 * to a safe default: no search, search by email, page 1.
 */
export function parseAdminUserQuery(params: {
  q?: QueryValue;
  field?: QueryValue;
  page?: QueryValue;
}): AdminUserQuery {
  const search = firstValue(params.q).trim().slice(0, MAX_SEARCH_LENGTH);
  const rawField = firstValue(params.field);
  const field = (SEARCH_FIELDS as readonly string[]).includes(rawField)
    ? (rawField as SearchField)
    : "email";
  const rawPage = firstValue(params.page);
  const parsed = /^\d{1,6}$/.test(rawPage) ? Number(rawPage) : 1;
  return { search, field, page: Math.max(1, parsed) };
}

/**
 * The `listUsers` query for an `AdminUserQuery`: newest users first, one
 * page of `ADMIN_PAGE_SIZE`, filtered by "contains" on the chosen field.
 */
export function listUsersQuery(query: AdminUserQuery) {
  return {
    limit: ADMIN_PAGE_SIZE,
    offset: (query.page - 1) * ADMIN_PAGE_SIZE,
    sortBy: "createdAt",
    sortDirection: "desc" as const,
    ...(query.search
      ? {
          searchValue: query.search,
          searchField: query.field,
          searchOperator: "contains" as const,
        }
      : {}),
  };
}

/** How many pages `total` users fill; at least 1. */
export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE));
}

/** The admin list URL for a query, keeping the search across pages. */
export function adminUsersURL(query: AdminUserQuery): string {
  const params = new URLSearchParams();
  if (query.search) {
    params.set("q", query.search);
    if (query.field !== "email") params.set("field", query.field);
  }
  if (query.page > 1) params.set("page", String(query.page));
  const search = params.toString();
  return search ? `${ADMIN_PATH}?${search}` : ADMIN_PATH;
}

/** The ban lengths the form offers. `seconds: null` never expires. */
export const BAN_DURATIONS = [
  { value: "1d", label: "1 day", seconds: 60 * 60 * 24 },
  { value: "7d", label: "7 days", seconds: 60 * 60 * 24 * 7 },
  { value: "30d", label: "30 days", seconds: 60 * 60 * 24 * 30 },
  { value: "never", label: "Until unbanned", seconds: null },
] as const;

export type BanDuration = (typeof BAN_DURATIONS)[number]["value"];

/**
 * The ban length in seconds for a form value, `null` for a ban that never
 * expires, or `undefined` when the value is not one of `BAN_DURATIONS`.
 */
export function banDurationSeconds(value: unknown): number | null | undefined {
  const duration = BAN_DURATIONS.find((item) => item.value === value);
  return duration ? duration.seconds : undefined;
}

/**
 * Why a ban reason is refused, or `null` when it is fine. A reason is
 * required (it is shown to other admins and kept on the user) and at most
 * `MAX_BAN_REASON_LENGTH` characters after trimming.
 */
export function validateBanReason(reason: unknown): string | null {
  if (typeof reason !== "string" || reason.trim() === "") {
    return "Enter a reason for the ban.";
  }
  if (reason.trim().length > MAX_BAN_REASON_LENGTH) {
    return `Keep the reason to ${MAX_BAN_REASON_LENGTH} characters or fewer.`;
  }
  return null;
}

/** A user's ban as the list shows it. */
export type BanState =
  | { status: "active" }
  | { status: "banned"; reason: string | null; expiresAt: Date | null };

/**
 * Whether a user is banned right now. A ban whose expiry has passed counts
 * as lifted: Better Auth clears it the next time the user signs in.
 */
export function banState(
  user: {
    banned?: boolean | null;
    banReason?: string | null;
    banExpires?: Date | string | null;
  },
  now: Date = new Date(),
): BanState {
  if (!user.banned) return { status: "active" };
  const expiresAt = user.banExpires ? new Date(user.banExpires) : null;
  if (expiresAt && expiresAt.getTime() <= now.getTime()) {
    return { status: "active" };
  }
  return { status: "banned", reason: user.banReason ?? null, expiresAt };
}

/**
 * A date as the admin list shows it: `2026-12-27`, or `2026-12-27 17:05 UTC`
 * with `withTime`. Always UTC, so the server and the browser render the
 * same text.
 */
export function formatAdminDate(
  value: Date | string,
  { withTime = false }: { withTime?: boolean } = {},
): string {
  const iso = new Date(value).toISOString();
  return withTime
    ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`
    : iso.slice(0, 10);
}

/** What the list says about a user's ban, such as "Banned until …". */
export function banLabel(ban: BanState): string {
  if (ban.status === "active") return "Active";
  return ban.expiresAt
    ? `Banned until ${formatAdminDate(ban.expiresAt, { withTime: true })}`
    : "Banned until unbanned";
}

/**
 * One of a user's sessions as an admin sees it. Never holds the session
 * token: Better Auth's answer is stripped of it before it gets here (see
 * `adminSessionsGuardPlugin` in `admin-plugin.ts`).
 */
export type AdminUserSession = {
  id: string;
  /** The browser's user agent when the session was made, if known. */
  userAgent: string | null;
  /** When the user signed in. */
  createdAt: Date;
  /** When the session was last used and extended (Better Auth's `updatedAt`). */
  updatedAt: Date;
  expiresAt: Date;
};

/** One row of the sessions list on a user's admin page; plain data. */
export type AdminSessionRow = {
  id: string;
  /** Such as "Firefox on Windows" (see `describeUserAgent`). */
  device: string;
  /** ISO date-times for `<time dateTime>`. */
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  /** The same times for people, in UTC (see `formatAdminDate`). */
  createdLabel: string;
  lastActiveLabel: string;
  expiresLabel: string;
};

/**
 * The rows for a user's sessions on their admin page: only sessions that
 * have not expired (an expired one no longer signs anyone in), the most
 * recently active first.
 */
export function toAdminSessionRows(
  sessions: readonly AdminUserSession[],
  now: Date = new Date(),
): AdminSessionRow[] {
  return sessions
    .filter((session) => session.expiresAt.getTime() > now.getTime())
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
    .map((session) => ({
      id: session.id,
      device: describeUserAgent(session.userAgent).label,
      createdAt: session.createdAt.toISOString(),
      lastActiveAt: session.updatedAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      createdLabel: formatAdminDate(session.createdAt, { withTime: true }),
      lastActiveLabel: formatAdminDate(session.updatedAt, { withTime: true }),
      expiresLabel: formatAdminDate(session.expiresAt, { withTime: true }),
    }));
}

/** Why an admin cannot sign themselves out everywhere from the admin area. */
export const SIGN_OUT_SELF_MESSAGE =
  "To sign yourself out of other devices, use your Sessions settings.";

/** The line above a user's sessions list. */
export function adminSessionsSummary(count: number): string {
  if (count === 0) return "Not signed in anywhere.";
  return count === 1
    ? "Signed in on 1 device or browser."
    : `Signed in on ${count} devices or browsers.`;
}
