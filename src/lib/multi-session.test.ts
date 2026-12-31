import { describe, expect, it } from "vitest";
import {
  ADD_ACCOUNT_PATH,
  isAddAccountSearch,
  MAXIMUM_DEVICE_SESSIONS,
  multiSessionPluginOptions,
  toDeviceAccounts,
  withAddAccount,
  type DeviceSessionInput,
} from "./multi-session";
import { SIGN_IN_PATH } from "./route-protection";

const NOW = new Date("2026-12-30T12:00:00Z");
const LATER = new Date("2026-12-31T12:00:00Z");
const EARLIER = new Date("2026-12-29T12:00:00Z");

function item(
  id: string,
  userId: string,
  overrides: {
    expiresAt?: Date;
    banned?: boolean | null;
    image?: string | null;
  } = {},
): DeviceSessionInput {
  return {
    session: {
      id,
      token: `token-${id}`,
      expiresAt: overrides.expiresAt ?? LATER,
    },
    user: {
      id: userId,
      name: `Name ${userId}`,
      email: `${userId}@example.test`,
      image: overrides.image,
      banned: overrides.banned,
    },
  };
}

describe("the limit", () => {
  it("keeps a small number of accounts per browser", () => {
    expect(MAXIMUM_DEVICE_SESSIONS).toBe(3);
    expect(multiSessionPluginOptions).toEqual({ maximumSessions: 3 });
  });
});

describe("add-account mode", () => {
  it("is /sign-in with addAccount=1", () => {
    expect(ADD_ACCOUNT_PATH).toBe(`${SIGN_IN_PATH}?addAccount=1`);
    expect(
      isAddAccountSearch(new URL(ADD_ACCOUNT_PATH, "http://x").search),
    ).toBe(true);
  });

  it.each(["", "?addAccount=0", "?addAccount=true", "?addaccount=1", "?x=1"])(
    "is off for %j",
    (search) => {
      expect(isAddAccountSearch(search)).toBe(false);
    },
  );

  it("adds the flag to a path with or without a query", () => {
    expect(withAddAccount("/two-factor")).toBe("/two-factor?addAccount=1");
    expect(withAddAccount("/two-factor?callbackURL=%2Fsettings")).toBe(
      "/two-factor?callbackURL=%2Fsettings&addAccount=1",
    );
  });
});

describe("toDeviceAccounts", () => {
  it("puts the current account first and leaves the tokens out", () => {
    const accounts = toDeviceAccounts(
      [item("s1", "ada"), item("s2", "bob")],
      "token-s2",
      NOW,
    );

    expect(accounts).toEqual([
      {
        sessionId: "s2",
        name: "Name bob",
        email: "bob@example.test",
        image: null,
        current: true,
      },
      {
        sessionId: "s1",
        name: "Name ada",
        email: "ada@example.test",
        image: null,
        current: false,
      },
    ]);
    expect(JSON.stringify(accounts)).not.toContain("token-");
  });

  it("drops expired sessions and banned accounts", () => {
    const accounts = toDeviceAccounts(
      [
        item("s1", "ada", { expiresAt: EARLIER }),
        item("s2", "bob", { banned: true }),
        item("s3", "cy", { banned: false }),
      ],
      "token-s3",
      NOW,
    );

    expect(accounts.map((a) => a.sessionId)).toEqual(["s3"]);
  });

  it("shows each account once, preferring the current session", () => {
    const accounts = toDeviceAccounts(
      [item("old", "ada"), item("new", "ada")],
      "token-new",
      NOW,
    );

    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ sessionId: "new", current: true });
  });

  it("keeps the avatar and accepts dates as strings", () => {
    const [account] = toDeviceAccounts(
      [
        {
          ...item("s1", "ada", { image: "https://img.example.test/a.png" }),
          session: {
            id: "s1",
            token: "token-s1",
            expiresAt: LATER.toISOString(),
          },
        },
      ],
      "other",
      NOW,
    );

    expect(account).toMatchObject({
      image: "https://img.example.test/a.png",
      current: false,
    });
  });
});
