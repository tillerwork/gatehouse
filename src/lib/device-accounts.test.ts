import { describe, expect, it } from "vitest";
import {
  ADD_ACCOUNT_PATH,
  canAddAccount,
  type DeviceSessionItem,
  isAddingAccount,
  isBanActive,
  MAXIMUM_DEVICE_ACCOUNTS,
  toDeviceAccounts,
} from "./device-accounts";

const now = new Date("2026-06-01T12:00:00Z");
const later = new Date("2026-06-08T12:00:00Z");
const earlier = new Date("2026-05-31T12:00:00Z");

function item(
  id: string,
  overrides: {
    expiresAt?: Date;
    banned?: boolean;
    banExpires?: Date | null;
    name?: string;
    image?: string | null;
  } = {},
): DeviceSessionItem {
  return {
    session: {
      id: `session-${id}`,
      token: `token-${id}`,
      expiresAt: overrides.expiresAt ?? later,
    },
    user: {
      name: overrides.name ?? `User ${id}`,
      email: `${id}@example.test`,
      image: overrides.image,
      banned: overrides.banned ?? false,
      banExpires: overrides.banExpires ?? null,
    },
  };
}

describe("toDeviceAccounts", () => {
  it("puts the current account first and leaves the tokens out", () => {
    const rows = toDeviceAccounts(
      [item("a"), item("b", { image: "https://img.example/b.png" })],
      "token-b",
      now,
    );

    expect(rows).toEqual([
      {
        sessionId: "session-b",
        name: "User b",
        email: "b@example.test",
        image: "https://img.example/b.png",
        current: true,
      },
      {
        sessionId: "session-a",
        name: "User a",
        email: "a@example.test",
        image: null,
        current: false,
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain("token-");
  });

  it("drops expired sessions and banned accounts", () => {
    const rows = toDeviceAccounts(
      [
        item("current"),
        item("expired", { expiresAt: earlier }),
        item("banned", { banned: true }),
        item("banned-until-later", { banned: true, banExpires: later }),
        item("ban-lapsed", { banned: true, banExpires: earlier }),
      ],
      "token-current",
      now,
    );

    expect(rows.map((row) => row.email)).toEqual([
      "current@example.test",
      "ban-lapsed@example.test",
    ]);
  });
});

describe("isBanActive", () => {
  it("is true for a ban without an end or with an end still ahead", () => {
    expect(isBanActive({ banned: true }, now)).toBe(true);
    expect(isBanActive({ banned: true, banExpires: later }, now)).toBe(true);
    expect(
      isBanActive({ banned: true, banExpires: later.toISOString() }, now),
    ).toBe(true);
  });

  it("is false when not banned or when the ban has lapsed", () => {
    expect(isBanActive({ banned: false }, now)).toBe(false);
    expect(isBanActive({ banned: null }, now)).toBe(false);
    expect(isBanActive({}, now)).toBe(false);
    expect(isBanActive({ banned: true, banExpires: earlier }, now)).toBe(false);
  });
});

describe("adding an account", () => {
  it("is asked for only by addAccount=1", () => {
    expect(isAddingAccount("?addAccount=1")).toBe(true);
    expect(isAddingAccount("callbackURL=%2Fsettings&addAccount=1")).toBe(true);
    expect(isAddingAccount("")).toBe(false);
    expect(isAddingAccount("?addAccount=true")).toBe(false);
    expect(isAddingAccount(new URL(ADD_ACCOUNT_PATH, "http://x").search)).toBe(
      true,
    );
  });

  it(`allows up to ${MAXIMUM_DEVICE_ACCOUNTS} accounts`, () => {
    expect(MAXIMUM_DEVICE_ACCOUNTS).toBe(3);
    expect(canAddAccount(1)).toBe(true);
    expect(canAddAccount(MAXIMUM_DEVICE_ACCOUNTS - 1)).toBe(true);
    expect(canAddAccount(MAXIMUM_DEVICE_ACCOUNTS)).toBe(false);
  });
});
