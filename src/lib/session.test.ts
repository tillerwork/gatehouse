import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { session as sessionTable } from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

// `headers()` only works inside a Next.js request; each test sets what the
// incoming request carries.
const requestHeaders = vi.hoisted(() => ({ current: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => requestHeaders.current,
}));

const testDb = vi.hoisted(() => ({ current: undefined as TestDb | undefined }));

// Back the app's `auth` instance with a PGlite database instead of
// DATABASE_URL.
vi.mock("@/lib/db", async () => {
  const { createTestDb } = await import("@/lib/db/test-utils");
  testDb.current = await createTestDb();
  return { db: testDb.current };
});

vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
vi.stubEnv("BETTER_AUTH_SECRET", "session-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { getSession } = await import("./session");
const { createTestSession } = await import("./auth-test-utils");

function database(): TestDb {
  if (!testDb.current) throw new Error("test database was not created");
  return testDb.current;
}

beforeEach(() => {
  requestHeaders.current = new Headers();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe("getSession", () => {
  it("returns null when the request has no cookie", async () => {
    await expect(getSession()).resolves.toBeNull();
  });

  it("returns the user for a valid session cookie", async () => {
    const login = await createTestSession(database(), {
      name: "Ada Lovelace",
      email: "ada@example.test",
    });
    requestHeaders.current = login.headers;

    const result = await getSession();

    expect(result?.user).toMatchObject({
      id: login.user.id,
      name: "Ada Lovelace",
      email: "ada@example.test",
    });
    expect(result?.session).toMatchObject({
      id: login.session.id,
      userId: login.user.id,
    });
  });

  it("reads the cookie from the request headers", async () => {
    const login = await createTestSession(database());
    requestHeaders.current = new Headers({
      cookie: login.headers.get("cookie") ?? "",
    });

    const result = await getSession();

    expect(result?.user.id).toBe(login.user.id);
  });

  it("returns null for a session token with a forged signature", async () => {
    const login = await createTestSession(database());
    requestHeaders.current = new Headers({
      cookie: `better-auth.session_token=${login.token}.forged-signature`,
    });

    await expect(getSession()).resolves.toBeNull();
  });

  it("returns null once the session has expired", async () => {
    const login = await createTestSession(database());
    await database()
      .update(sessionTable)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(sessionTable.id, login.session.id));
    requestHeaders.current = login.headers;

    await expect(getSession()).resolves.toBeNull();
  });
});
