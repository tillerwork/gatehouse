import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { session as sessionTable, user as userTable } from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";

// The actions run against the app's real `auth` instance on a PGlite
// database, so these tests prove the role checks the app and Better Auth
// apply, not a mock of them.

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const requestHeaders = vi.hoisted(() => ({ current: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => requestHeaders.current,
}));

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ refresh }));

const testDb = vi.hoisted(() => ({ current: undefined as TestDb | undefined }));
vi.mock("@/lib/db", async () => {
  const { createTestDb } = await import("@/lib/db/test-utils");
  testDb.current = await createTestDb();
  return { db: testDb.current };
});

vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
vi.stubEnv("BETTER_AUTH_SECRET", "admin-actions-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { banUser, revokeUserSessions, unbanUser } = await import("./actions");
const { getSession, UnauthorizedError } = await import("@/lib/session");
const { getUserForAdmin, listUserSessionsForAdmin } =
  await import("@/lib/admin-session");
const { createTestSession } = await import("@/lib/auth-test-utils");

function database(): TestDb {
  if (!testDb.current) throw new Error("test database was not created");
  return testDb.current;
}

type Person = { id: string; headers: Headers };

async function person(role: string): Promise<Person> {
  const login = await createTestSession(database(), {
    email: `${role}-${crypto.randomUUID()}@example.test`,
    name: `${role} user`,
  });
  await database()
    .update(userTable)
    .set({ role })
    .where(eq(userTable.id, login.user.id));
  return { id: login.user.id, headers: login.headers };
}

function actAs(user: Person) {
  requestHeaders.current = user.headers;
}

async function userRow(id: string) {
  const [row] = await database()
    .select()
    .from(userTable)
    .where(eq(userTable.id, id));
  return row;
}

async function sessionCount(userId: string) {
  const rows = await database()
    .select({ id: sessionTable.id })
    .from(sessionTable)
    .where(eq(sessionTable.userId, userId));
  return rows.length;
}

const NOT_ALLOWED = { ok: false, error: "Only admins can do that." };

beforeEach(() => {
  requestHeaders.current = new Headers();
  refresh.mockClear();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe("admin actions", () => {
  it.each([
    ["banUser", () => banUser("u-1", "Spam", "7d")],
    ["unbanUser", () => unbanUser("u-1")],
    ["revokeUserSessions", () => revokeUserSessions("u-1")],
  ])("%s rejects a signed-out request", async (_name, action) => {
    await expect(action()).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("rejects a forged session cookie", async () => {
    requestHeaders.current = new Headers({
      cookie: `${SESSION_COOKIE_NAME}=made-up.forged-signature`,
    });

    await expect(banUser("u-1", "Spam", "7d")).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  describe("as a non-admin", () => {
    it("cannot ban anyone", async () => {
      const user = await person("user");
      const target = await person("user");
      actAs(user);

      expect(await banUser(target.id, "Spam", "7d")).toEqual(NOT_ALLOWED);
      expect((await userRow(target.id)).banned).toBe(false);
      expect(await sessionCount(target.id)).toBe(1);
      expect(refresh).not.toHaveBeenCalled();
    });

    it("cannot unban anyone", async () => {
      const admin = await person("admin");
      const user = await person("user");
      const target = await person("user");
      actAs(admin);
      expect(await banUser(target.id, "Spam", "never")).toEqual({ ok: true });

      actAs(user);
      expect(await unbanUser(target.id)).toEqual(NOT_ALLOWED);
      expect((await userRow(target.id)).banned).toBe(true);
    });

    it("is refused before the input is even looked at", async () => {
      actAs(await person("user"));

      expect(await banUser("", "", "bogus")).toEqual(NOT_ALLOWED);
    });
  });

  describe("as an admin", () => {
    it("bans a user with a reason and expiry, ending their sessions", async () => {
      const admin = await person("admin");
      const target = await person("user");
      actAs(admin);

      const result = await banUser(target.id, "  Spamming  ", "1d");

      expect(result).toEqual({ ok: true });
      const row = await userRow(target.id);
      expect(row.banned).toBe(true);
      expect(row.banReason).toBe("Spamming");
      expect(row.banExpires).toBeInstanceOf(Date);
      expect(await sessionCount(target.id)).toBe(0);
      expect(refresh).toHaveBeenCalledOnce();
    });

    it("bans until unbanned with `never`", async () => {
      const admin = await person("admin");
      const target = await person("user");
      actAs(admin);

      expect(await banUser(target.id, "Abuse", "never")).toEqual({ ok: true });
      expect((await userRow(target.id)).banExpires).toBeNull();
    });

    it("unbans a user", async () => {
      const admin = await person("admin");
      const target = await person("user");
      actAs(admin);
      await banUser(target.id, "Spam", "7d");

      expect(await unbanUser(target.id)).toEqual({ ok: true });
      expect(await userRow(target.id)).toMatchObject({
        banned: false,
        banReason: null,
        banExpires: null,
      });
    });

    it("cannot ban themselves", async () => {
      const admin = await person("admin");
      actAs(admin);

      expect(await banUser(admin.id, "Oops", "7d")).toEqual({
        ok: false,
        error: "You can't ban yourself.",
      });
      expect((await userRow(admin.id)).banned).toBe(false);
    });

    it("needs a reason", async () => {
      const admin = await person("admin");
      const target = await person("user");
      actAs(admin);

      expect(await banUser(target.id, "   ", "7d")).toEqual({
        ok: false,
        error: "Enter a reason for the ban.",
      });
      expect((await userRow(target.id)).banned).toBe(false);
    });

    it("refuses a duration that is not offered", async () => {
      const admin = await person("admin");
      const target = await person("user");
      actAs(admin);

      expect(await banUser(target.id, "Spam", 1)).toEqual({
        ok: false,
        error: "Choose how long the ban lasts.",
      });
      expect((await userRow(target.id)).banned).toBe(false);
    });

    it("reports a user that does not exist", async () => {
      actAs(await person("admin"));

      expect(await banUser("no-such-user", "Spam", "7d")).toEqual({
        ok: false,
        error: "That user no longer exists.",
      });
      expect(await unbanUser({ id: "x" })).toEqual({
        ok: false,
        error: "That user no longer exists.",
      });
    });
  });
});

async function sessionTokens(userId: string) {
  const rows = await database()
    .select({ token: sessionTable.token })
    .from(sessionTable)
    .where(eq(sessionTable.userId, userId));
  return rows.map((row) => row.token);
}

/** Whether `user`'s session cookie still signs them in. */
async function stillSignedIn(user: Person): Promise<boolean> {
  const previous = requestHeaders.current;
  requestHeaders.current = user.headers;
  try {
    return (await getSession()) !== null;
  } finally {
    requestHeaders.current = previous;
  }
}

describe("signing a user out everywhere", () => {
  it("is refused to a non-admin, and nothing changes", async () => {
    const user = await person("user");
    const target = await person("user");
    actAs(user);

    expect(await revokeUserSessions(target.id)).toEqual(NOT_ALLOWED);
    expect(await sessionCount(target.id)).toBe(1);
    expect(await stillSignedIn(target)).toBe(true);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("ends every session of the user for an admin, without a ban", async () => {
    const admin = await person("admin");
    const target = await person("user");
    const second = await createTestSession(database(), {
      email: `second-${crypto.randomUUID()}@example.test`,
    });
    await database()
      .update(sessionTable)
      .set({ userId: target.id })
      .where(eq(sessionTable.userId, second.user.id));
    expect(await sessionCount(target.id)).toBe(2);
    actAs(admin);

    expect(await revokeUserSessions(target.id)).toEqual({ ok: true });

    expect(await sessionCount(target.id)).toBe(0);
    expect(await stillSignedIn(target)).toBe(false);
    expect((await userRow(target.id)).banned).toBe(false);
    expect(await stillSignedIn(admin)).toBe(true);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("does not let an admin sign themselves out here", async () => {
    const admin = await person("admin");
    actAs(admin);

    expect(await revokeUserSessions(admin.id)).toEqual({
      ok: false,
      error: "Sign out your own devices from your session settings.",
    });
    expect(await stillSignedIn(admin)).toBe(true);
  });

  it("reports a user that does not exist", async () => {
    actAs(await person("admin"));

    expect(await revokeUserSessions("no-such-user")).toEqual({
      ok: false,
      error: "That user no longer exists.",
    });
    expect(await revokeUserSessions(42)).toEqual({
      ok: false,
      error: "That user no longer exists.",
    });
  });
});

describe("admin session helpers", () => {
  it("list a user's sessions for an admin without their tokens", async () => {
    const admin = await person("admin");
    const target = await person("user");
    const [token] = await sessionTokens(target.id);
    actAs(admin);

    const sessions = await listUserSessionsForAdmin(target.id);

    expect(sessions).toHaveLength(1);
    expect(Object.keys(sessions![0]).sort()).toEqual([
      "createdAt",
      "expiresAt",
      "id",
      "updatedAt",
      "userAgent",
    ]);
    expect(JSON.stringify(sessions)).not.toContain(token);
  });

  it("give a non-admin nothing", async () => {
    const user = await person("user");
    const target = await person("user");
    actAs(user);

    expect(await listUserSessionsForAdmin(target.id)).toBeNull();
    expect(await getUserForAdmin(target.id)).toBeNull();
  });

  it("look a user up for an admin, and give null for an unknown id", async () => {
    const admin = await person("admin");
    const target = await person("user");
    actAs(admin);

    expect(await getUserForAdmin(target.id)).toMatchObject({
      id: target.id,
      role: "user",
      banned: false,
    });
    expect(await getUserForAdmin("no-such-user")).toBeNull();
  });

  it("throw for a signed-out request", async () => {
    await expect(listUserSessionsForAdmin("u-1")).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    await expect(getUserForAdmin("u-1")).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });
});
