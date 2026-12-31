import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { session as sessionTable, user as userTable } from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";

// The action runs against the app's real `auth` instance on a PGlite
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
vi.stubEnv("BETTER_AUTH_SECRET", "admin-sessions-actions-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { revokeUserSessions } = await import("./actions");
const { UnauthorizedError } = await import("@/lib/session");
const { SIGN_OUT_SELF_MESSAGE } = await import("@/lib/admin");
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

/** Signs `user` in once more, as another device. */
async function anotherSession(user: Person) {
  await database()
    .insert(sessionTable)
    .values({
      id: crypto.randomUUID(),
      userId: user.id,
      token: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
}

function actAs(user: Person) {
  requestHeaders.current = user.headers;
}

async function sessionCount(userId: string) {
  const rows = await database()
    .select({ id: sessionTable.id })
    .from(sessionTable)
    .where(eq(sessionTable.userId, userId));
  return rows.length;
}

beforeEach(() => {
  requestHeaders.current = new Headers();
  refresh.mockClear();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe("revokeUserSessions", () => {
  it("rejects a signed-out request", async () => {
    await expect(revokeUserSessions("u-1")).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it("refuses a non-admin and changes nothing", async () => {
    const user = await person("user");
    const target = await person("user");
    actAs(user);

    expect(await revokeUserSessions(target.id)).toEqual({
      ok: false,
      error: "Only admins can do that.",
    });
    expect(await sessionCount(target.id)).toBe(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("ends every session of the user for an admin", async () => {
    const admin = await person("admin");
    const target = await person("user");
    await anotherSession(target);
    expect(await sessionCount(target.id)).toBe(2);
    actAs(admin);

    expect(await revokeUserSessions(target.id)).toEqual({ ok: true });
    expect(await sessionCount(target.id)).toBe(0);
    expect(await sessionCount(admin.id)).toBe(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("does not let an admin sign themselves out from the admin area", async () => {
    const admin = await person("admin");
    actAs(admin);

    expect(await revokeUserSessions(admin.id)).toEqual({
      ok: false,
      error: SIGN_OUT_SELF_MESSAGE,
    });
    expect(await sessionCount(admin.id)).toBe(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("says so when the user does not exist", async () => {
    const admin = await person("admin");
    actAs(admin);

    expect(await revokeUserSessions("no-such-user")).toEqual({
      ok: false,
      error: "That user no longer exists.",
    });
  });

  it.each([[""], [42], [null], ["x".repeat(256)]])(
    "refuses a malformed user id (%j)",
    async (userId) => {
      const admin = await person("admin");
      actAs(admin);

      expect(await revokeUserSessions(userId)).toEqual({
        ok: false,
        error: "That user no longer exists.",
      });
    },
  );
});
