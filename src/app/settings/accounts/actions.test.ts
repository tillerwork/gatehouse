import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  account as accountTable,
  session as sessionTable,
} from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";

// The action runs against the app's real `auth` instance on a PGlite
// database, so these tests prove the guards Better Auth and the app apply,
// not a mock of them.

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
vi.stubEnv("BETTER_AUTH_SECRET", "unlink-action-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");
vi.stubEnv("GITHUB_CLIENT_ID", "gh-id");
vi.stubEnv("GITHUB_CLIENT_SECRET", "gh-secret");
vi.stubEnv("GOOGLE_CLIENT_ID", "");
vi.stubEnv("GOOGLE_CLIENT_SECRET", "");

const { unlinkSignInMethod } = await import("./actions");
const { UnauthorizedError } = await import("@/lib/session");
const { createTestSession } = await import("@/lib/auth-test-utils");
const { LAST_SIGN_IN_METHOD_MESSAGE } = await import("@/lib/sign-in-methods");

function database(): TestDb {
  if (!testDb.current) throw new Error("test database was not created");
  return testDb.current;
}

/** Signs a new user in and makes the next request carry their cookie. */
async function signIn() {
  const login = await createTestSession(database(), {
    email: `linker-${crypto.randomUUID()}@example.test`,
  });
  requestHeaders.current = login.headers;
  return login;
}

/** Links an account row for `providerId` to `userId`. */
async function addAccount(userId: string, providerId: string) {
  await database()
    .insert(accountTable)
    .values({
      id: crypto.randomUUID(),
      accountId: providerId === "credential" ? userId : crypto.randomUUID(),
      providerId,
      userId,
      password: providerId === "credential" ? "hashed-password" : null,
      updatedAt: new Date(),
    });
}

async function providersOf(userId: string) {
  const rows = await database()
    .select({ providerId: accountTable.providerId })
    .from(accountTable)
    .where(eq(accountTable.userId, userId));
  return rows.map((row) => row.providerId).sort();
}

beforeEach(() => {
  requestHeaders.current = new Headers();
  refresh.mockClear();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe("unlinkSignInMethod", () => {
  it("rejects a signed-out request", async () => {
    await expect(unlinkSignInMethod("github")).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it("rejects a forged session cookie", async () => {
    requestHeaders.current = new Headers({
      cookie: `${SESSION_COOKIE_NAME}=made-up.forged-signature`,
    });

    await expect(unlinkSignInMethod("github")).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it("unlinks GitHub when another sign-in method is left", async () => {
    const { user } = await signIn();
    await addAccount(user.id, "credential");
    await addAccount(user.id, "github");

    await expect(unlinkSignInMethod("github")).resolves.toEqual({ ok: true });

    expect(await providersOf(user.id)).toEqual(["credential"]);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("refuses to unlink the last remaining sign-in method", async () => {
    const { user } = await signIn();
    await addAccount(user.id, "github");

    await expect(unlinkSignInMethod("github")).resolves.toEqual({
      ok: false,
      error: LAST_SIGN_IN_METHOD_MESSAGE,
    });

    expect(await providersOf(user.id)).toEqual(["github"]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("refuses when a provider linked twice is the only method", async () => {
    const { user } = await signIn();
    await addAccount(user.id, "github");
    await addAccount(user.id, "github");

    await expect(unlinkSignInMethod("github")).resolves.toEqual({
      ok: false,
      error: LAST_SIGN_IN_METHOD_MESSAGE,
    });

    expect(await providersOf(user.id)).toEqual(["github", "github"]);
  });

  it("refuses a provider that is not linked", async () => {
    const { user } = await signIn();
    await addAccount(user.id, "credential");

    const result = await unlinkSignInMethod("github");

    expect(result).toEqual({
      ok: false,
      error: "That sign-in method isn't linked to your account.",
    });
    expect(await providersOf(user.id)).toEqual(["credential"]);
  });

  it.each([["credential"], ["google"], ["twitter"], [""], [42], [null]])(
    "refuses to remove %j, which is not a switched-on provider",
    async (providerId) => {
      const { user } = await signIn();
      await addAccount(user.id, "credential");
      await addAccount(user.id, "github");
      await addAccount(user.id, "google");

      const result = await unlinkSignInMethod(providerId);

      expect(result).toEqual({
        ok: false,
        error: "That sign-in method can't be removed here.",
      });
      expect(await providersOf(user.id)).toEqual([
        "credential",
        "github",
        "google",
      ]);
    },
  );

  it("only ever touches the signed-in user's own accounts", async () => {
    const other = await createTestSession(database(), {
      email: `other-${crypto.randomUUID()}@example.test`,
    });
    await addAccount(other.user.id, "credential");
    await addAccount(other.user.id, "github");
    const { user } = await signIn();
    await addAccount(user.id, "credential");

    const result = await unlinkSignInMethod("github");

    expect(result.ok).toBe(false);
    expect(await providersOf(other.user.id)).toEqual(["credential", "github"]);
  });

  it("asks for a recent sign-in when the session is not fresh", async () => {
    const login = await signIn();
    await addAccount(login.user.id, "credential");
    await addAccount(login.user.id, "github");
    await database()
      .update(sessionTable)
      .set({ createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) })
      .where(eq(sessionTable.id, login.session.id));

    const result = await unlinkSignInMethod("github");

    expect(result).toEqual({
      ok: false,
      error:
        "For your security, sign out and sign in again before removing a sign-in method.",
    });
    expect(await providersOf(login.user.id)).toEqual(["credential", "github"]);
  });
});
