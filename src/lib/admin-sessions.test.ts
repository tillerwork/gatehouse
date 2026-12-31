import { describe, expect, it } from "vitest";
import {
  adminSessionsSummary,
  type AdminUserSession,
  toAdminSessionRows,
} from "./admin-sessions";

const NOW = new Date("2026-12-31T12:00:00.000Z");

const FIREFOX =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

function session(
  id: string,
  overrides: Partial<AdminUserSession> = {},
): AdminUserSession {
  return {
    id,
    userAgent: FIREFOX,
    createdAt: new Date("2026-12-30T09:00:00.000Z"),
    updatedAt: new Date("2026-12-30T09:00:00.000Z"),
    expiresAt: new Date("2027-01-06T09:00:00.000Z"),
    ...overrides,
  };
}

describe("toAdminSessionRows", () => {
  it("describes the device and gives every time for machines and people", () => {
    const [row] = toAdminSessionRows(
      [
        session("s-1", {
          createdAt: new Date("2026-12-26T17:30:00.000Z"),
          updatedAt: new Date("2026-12-30T08:05:00.000Z"),
        }),
      ],
      NOW,
    );

    expect(row).toEqual({
      id: "s-1",
      device: "Firefox on Windows",
      createdAt: "2026-12-26T17:30:00.000Z",
      createdLabel: "Dec 26, 2026, 5:30 PM UTC",
      lastActiveAt: "2026-12-30T08:05:00.000Z",
      lastActiveLabel: "Dec 30, 2026, 8:05 AM UTC",
      expiresAt: "2027-01-06T09:00:00.000Z",
      expiresLabel: "Jan 6, 2027, 9:00 AM UTC",
    });
  });

  it("shows the most recently active session first", () => {
    const rows = toAdminSessionRows(
      [
        session("old", { updatedAt: new Date("2026-12-29T00:00:00.000Z") }),
        session("new", {
          userAgent: IPHONE,
          updatedAt: new Date("2026-12-31T11:00:00.000Z"),
        }),
      ],
      NOW,
    );

    expect(rows.map((row) => [row.id, row.device])).toEqual([
      ["new", "Safari on iOS"],
      ["old", "Firefox on Windows"],
    ]);
  });

  it("leaves out sessions that have expired", () => {
    const rows = toAdminSessionRows(
      [
        session("live"),
        session("expired", { expiresAt: new Date("2026-12-31T11:59:59.000Z") }),
        session("now", { expiresAt: NOW }),
      ],
      NOW,
    );

    expect(rows.map((row) => row.id)).toEqual(["live"]);
  });

  it("copies nothing beyond the listed fields, such as a token", () => {
    const withToken = {
      ...session("s-1"),
      token: "secret-session-token",
      ipAddress: "203.0.113.7",
    };

    const [row] = toAdminSessionRows([withToken], NOW);

    expect(JSON.stringify(row)).not.toContain("secret-session-token");
    expect(Object.keys(row)).not.toContain("token");
  });

  it("handles a missing user agent", () => {
    const [row] = toAdminSessionRows(
      [session("s-1", { userAgent: null })],
      NOW,
    );

    expect(row.device).toBe("Unknown device");
  });
});

describe("adminSessionsSummary", () => {
  it("counts devices", () => {
    expect(adminSessionsSummary(0)).toBe("Not signed in anywhere.");
    expect(adminSessionsSummary(1)).toBe("Signed in on 1 device.");
    expect(adminSessionsSummary(3)).toBe("Signed in on 3 devices.");
  });
});
