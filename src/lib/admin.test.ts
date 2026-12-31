import { describe, expect, it } from "vitest";
import {
  ADMIN_PAGE_SIZE,
  adminRoles,
  adminSessionsSummary,
  adminUserPath,
  adminUsersURL,
  banDurationSeconds,
  banLabel,
  banState,
  formatAdminDate,
  isAppAdmin,
  listUsersQuery,
  MAX_BAN_REASON_LENGTH,
  MAX_SEARCH_LENGTH,
  pageCount,
  parseAdminUserQuery,
  toAdminSessionRows,
  validateBanReason,
} from "./admin";

describe("app roles", () => {
  it("lets admins list, look up and ban users", () => {
    expect(
      adminRoles.admin.authorize({ user: ["list", "get", "ban"] }).success,
    ).toBe(true);
  });

  it.each(["impersonate", "impersonate-admins"] as const)(
    "never grants %s, to any role",
    (permission) => {
      for (const role of Object.values(adminRoles)) {
        expect(role.authorize({ user: [permission] }).success).toBe(false);
      }
    },
  );

  it.each([
    "create",
    "delete",
    "set-role",
    "set-password",
    "set-email",
    "update",
  ] as const)("does not let admins %s users", (permission) => {
    expect(adminRoles.admin.authorize({ user: [permission] }).success).toBe(
      false,
    );
  });

  it("lets admins list a user's sessions and sign them out", () => {
    expect(
      adminRoles.admin.authorize({ session: ["list", "revoke"] }).success,
    ).toBe(true);
  });

  it("does not let admins delete session rows", () => {
    expect(adminRoles.admin.authorize({ session: ["delete"] }).success).toBe(
      false,
    );
  });

  it("gives plain users no admin permissions", () => {
    expect(adminRoles.user.authorize({ user: ["list"] }).success).toBe(false);
    expect(adminRoles.user.authorize({ user: ["ban"] }).success).toBe(false);
    expect(adminRoles.user.authorize({ session: ["list"] }).success).toBe(
      false,
    );
    expect(adminRoles.user.authorize({ session: ["revoke"] }).success).toBe(
      false,
    );
  });

  it("recognises the admin role in a stored role string", () => {
    expect(isAppAdmin("admin")).toBe(true);
    expect(isAppAdmin("user, admin")).toBe(true);
    expect(isAppAdmin("user")).toBe(false);
    expect(isAppAdmin("administrator")).toBe(false);
    expect(isAppAdmin(null)).toBe(false);
    expect(isAppAdmin(undefined)).toBe(false);
  });
});

describe("parseAdminUserQuery", () => {
  it("defaults to everyone, by email, page 1", () => {
    expect(parseAdminUserQuery({})).toEqual({
      search: "",
      field: "email",
      page: 1,
    });
  });

  it("reads a trimmed search, the field and the page", () => {
    expect(
      parseAdminUserQuery({ q: "  ada ", field: "name", page: "3" }),
    ).toEqual({ search: "ada", field: "name", page: 3 });
  });

  it("takes the first value of a repeated parameter", () => {
    expect(
      parseAdminUserQuery({ q: ["ada", "eve"], page: ["2", "9"] }),
    ).toEqual({ search: "ada", field: "email", page: 2 });
  });

  it.each(["0", "-1", "abc", "1.5", "9999999", ""])(
    "falls back to page 1 for %j",
    (page) => {
      expect(parseAdminUserQuery({ page }).page).toBe(1);
    },
  );

  it("ignores an unknown search field", () => {
    expect(parseAdminUserQuery({ field: "password" }).field).toBe("email");
  });

  it("cuts a very long search", () => {
    const query = parseAdminUserQuery({ q: "a".repeat(500) });
    expect(query.search).toHaveLength(MAX_SEARCH_LENGTH);
  });
});

describe("listUsersQuery", () => {
  it("asks for one page, newest first, without a search", () => {
    expect(listUsersQuery({ search: "", field: "email", page: 1 })).toEqual({
      limit: ADMIN_PAGE_SIZE,
      offset: 0,
      sortBy: "createdAt",
      sortDirection: "desc",
    });
  });

  it("offsets later pages and searches with contains", () => {
    expect(listUsersQuery({ search: "ada", field: "name", page: 3 })).toEqual({
      limit: ADMIN_PAGE_SIZE,
      offset: 2 * ADMIN_PAGE_SIZE,
      sortBy: "createdAt",
      sortDirection: "desc",
      searchValue: "ada",
      searchField: "name",
      searchOperator: "contains",
    });
  });
});

describe("paging", () => {
  it("counts pages, with at least one", () => {
    expect(pageCount(0)).toBe(1);
    expect(pageCount(ADMIN_PAGE_SIZE)).toBe(1);
    expect(pageCount(ADMIN_PAGE_SIZE + 1)).toBe(2);
  });

  it("builds list URLs that keep the search", () => {
    expect(adminUsersURL({ search: "", field: "email", page: 1 })).toBe(
      "/admin",
    );
    expect(adminUsersURL({ search: "ada", field: "email", page: 2 })).toBe(
      "/admin?q=ada&page=2",
    );
    expect(adminUsersURL({ search: "a&b", field: "name", page: 1 })).toBe(
      "/admin?q=a%26b&field=name",
    );
  });
});

describe("bans", () => {
  it("maps each offered duration to seconds, and never to null", () => {
    expect(banDurationSeconds("1d")).toBe(86_400);
    expect(banDurationSeconds("7d")).toBe(7 * 86_400);
    expect(banDurationSeconds("30d")).toBe(30 * 86_400);
    expect(banDurationSeconds("never")).toBeNull();
  });

  it.each([undefined, "", "5y", 60, null])(
    "refuses an unknown duration %j",
    (value) => {
      expect(banDurationSeconds(value)).toBeUndefined();
    },
  );

  it("requires a reason of reasonable length", () => {
    expect(validateBanReason("Spam")).toBeNull();
    expect(validateBanReason("   ")).toBe("Enter a reason for the ban.");
    expect(validateBanReason(undefined)).toBe("Enter a reason for the ban.");
    expect(validateBanReason(42)).toBe("Enter a reason for the ban.");
    expect(validateBanReason("x".repeat(MAX_BAN_REASON_LENGTH))).toBeNull();
    expect(validateBanReason("x".repeat(MAX_BAN_REASON_LENGTH + 1))).toMatch(
      /200 characters or fewer/,
    );
  });

  const now = new Date("2026-12-27T12:00:00Z");

  it("reads a user's ban state, treating an expired ban as lifted", () => {
    expect(banState({ banned: false }, now)).toEqual({ status: "active" });
    expect(banState({ banned: null }, now)).toEqual({ status: "active" });
    expect(
      banState({ banned: true, banReason: "Spam", banExpires: null }, now),
    ).toEqual({ status: "banned", reason: "Spam", expiresAt: null });
    expect(
      banState(
        { banned: true, banExpires: "2026-12-28T12:00:00Z", banReason: null },
        now,
      ),
    ).toEqual({
      status: "banned",
      reason: null,
      expiresAt: new Date("2026-12-28T12:00:00Z"),
    });
    expect(
      banState({ banned: true, banExpires: "2026-12-27T11:00:00Z" }, now),
    ).toEqual({ status: "active" });
  });

  it("labels the ban state", () => {
    expect(banLabel({ status: "active" })).toBe("Active");
    expect(banLabel({ status: "banned", reason: null, expiresAt: null })).toBe(
      "Banned until unbanned",
    );
    expect(
      banLabel({
        status: "banned",
        reason: null,
        expiresAt: new Date("2026-12-28T09:05:00Z"),
      }),
    ).toBe("Banned until 2026-12-28 09:05 UTC");
  });

  it("formats dates in UTC", () => {
    expect(formatAdminDate("2026-01-02T23:30:00Z")).toBe("2026-01-02");
    expect(
      formatAdminDate(new Date("2026-01-02T23:30:00Z"), { withTime: true }),
    ).toBe("2026-01-02 23:30 UTC");
  });
});

describe("adminUserPath", () => {
  it("is the user's page under /admin, with the id escaped", () => {
    expect(adminUserPath("u-1")).toBe("/admin/users/u-1");
    expect(adminUserPath("a/b?c")).toBe("/admin/users/a%2Fb%3Fc");
  });
});

describe("toAdminSessionRows", () => {
  const now = new Date("2027-01-01T12:00:00Z");
  const session = (
    id: string,
    updatedAt: string,
    expiresAt = "2027-01-08T12:00:00Z",
  ) => ({
    id,
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
    createdAt: new Date("2026-12-30T09:15:00Z"),
    updatedAt: new Date(updatedAt),
    expiresAt: new Date(expiresAt),
  });

  it("shows the device and the times in UTC, never a token", () => {
    const [row] = toAdminSessionRows(
      [session("s-1", "2027-01-01T10:30:00Z")],
      now,
    );

    expect(row).toEqual({
      id: "s-1",
      device: "Firefox on Windows",
      createdAt: "2026-12-30T09:15:00.000Z",
      lastActiveAt: "2027-01-01T10:30:00.000Z",
      expiresAt: "2027-01-08T12:00:00.000Z",
      createdLabel: "2026-12-30 09:15 UTC",
      lastActiveLabel: "2027-01-01 10:30 UTC",
      expiresLabel: "2027-01-08 12:00 UTC",
    });
    expect(Object.keys(row)).not.toContain("token");
  });

  it("leaves out expired sessions", () => {
    const rows = toAdminSessionRows(
      [
        session("live", "2027-01-01T10:00:00Z"),
        session("gone", "2026-12-20T10:00:00Z", "2026-12-27T10:00:00Z"),
        session("edge", "2027-01-01T09:00:00Z", "2027-01-01T12:00:00Z"),
      ],
      now,
    );

    expect(rows.map((row) => row.id)).toEqual(["live"]);
  });

  it("lists the most recently active first", () => {
    const rows = toAdminSessionRows(
      [
        session("old", "2026-12-31T08:00:00Z"),
        session("new", "2027-01-01T11:00:00Z"),
        session("mid", "2027-01-01T01:00:00Z"),
      ],
      now,
    );

    expect(rows.map((row) => row.id)).toEqual(["new", "mid", "old"]);
  });

  it("names an unknown device", () => {
    const [row] = toAdminSessionRows(
      [{ ...session("s-1", "2027-01-01T10:00:00Z"), userAgent: null }],
      now,
    );

    expect(row.device).toBe("Unknown device");
  });
});

describe("adminSessionsSummary", () => {
  it("counts the sessions", () => {
    expect(adminSessionsSummary(0)).toBe("Not signed in anywhere.");
    expect(adminSessionsSummary(1)).toBe("Signed in on 1 device or browser.");
    expect(adminSessionsSummary(3)).toBe("Signed in on 3 devices or browsers.");
  });
});
