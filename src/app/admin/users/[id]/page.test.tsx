import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { session as sessionTable, user as userTable } from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";

// The page runs the real `requireAdmin()` and Better Auth's admin endpoints
// against a PGlite database, so these tests prove the server-side role
// check and what reaches the HTML, not a mock.

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const requestHeaders = vi.hoisted(() => ({ current: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => requestHeaders.current,
}));

const testDb = vi.hoisted(() => ({ current: undefined as TestDb | undefined }));
vi.mock("@/lib/db", async () => {
  const { createTestDb } = await import("@/lib/db/test-utils");
  testDb.current = await createTestDb();
  return { db: testDb.current };
});

vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
vi.stubEnv("BETTER_AUTH_SECRET", "admin-user-page-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { default: AdminUserPage } = await import("./page");
const { createTestSession } = await import("@/lib/auth-test-utils");

function database(): TestDb {
  if (!testDb.current) throw new Error("test database was not created");
  return testDb.current;
}

/** The digest a rejected `redirect()` or `notFound()` call carries. */
async function interrupt(promise: Promise<unknown>): Promise<string> {
  const error: unknown = await promise.then(
    () => {
      throw new Error("expected the call to be interrupted, but it resolved");
    },
    (reason: unknown) => reason,
  );
  const digest = (error as { digest?: unknown }).digest;
  if (typeof digest !== "string") throw error;
  return digest;
}

const NOT_FOUND = "NEXT_HTTP_ERROR_FALLBACK;404";

function page(id: string) {
  return AdminUserPage({
    params: Promise.resolve({ id }),
    searchParams: Promise.resolve({}),
  });
}

async function signedIn(role: string | null, name = "Ada Lovelace") {
  const login = await createTestSession(database(), {
    name,
    email: `${name.split(" ")[0].toLowerCase()}-${crypto.randomUUID()}@example.test`,
  });
  await database()
    .update(userTable)
    .set({ role })
    .where(eq(userTable.id, login.user.id));
  requestHeaders.current = login.headers;
  return login;
}

/** A user with two sessions (one of them expired) and their tokens. */
async function userWithSessions() {
  const grace = await createTestSession(database(), {
    name: "Grace Hopper",
    email: `grace-${crypto.randomUUID()}@example.test`,
  });
  const hour = 60 * 60 * 1000;
  const firefox = {
    id: crypto.randomUUID(),
    userId: grace.user.id,
    token: `tok-${crypto.randomUUID()}`,
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
    expiresAt: new Date(Date.now() + 24 * hour),
    createdAt: new Date(Date.now() - 2 * hour),
    updatedAt: new Date(Date.now() - hour),
  };
  const expired = {
    id: crypto.randomUUID(),
    userId: grace.user.id,
    token: `tok-${crypto.randomUUID()}`,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari",
    expiresAt: new Date(Date.now() - hour),
    createdAt: new Date(Date.now() - 48 * hour),
    updatedAt: new Date(Date.now() - 47 * hour),
  };
  await database().insert(sessionTable).values([firefox, expired]);
  const tokens = (
    await database()
      .select({ token: sessionTable.token })
      .from(sessionTable)
      .where(eq(sessionTable.userId, grace.user.id))
  ).map((row) => row.token);
  return { grace, tokens, liveId: firefox.id, expiredId: expired.id };
}

beforeEach(() => {
  requestHeaders.current = new Headers();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe("/admin/users/[id]", () => {
  it("sends a signed-out visitor to sign in and back", async () => {
    const digest = await interrupt(page("u-1"));

    expect(digest.startsWith("NEXT_REDIRECT;")).toBe(true);
    expect(digest.split(";")[2]).toBe(
      `/sign-in?callbackURL=${encodeURIComponent("/admin/users/u-1")}`,
    );
  });

  it("does not trust a forged session cookie", async () => {
    requestHeaders.current = new Headers({
      cookie: `${SESSION_COOKIE_NAME}=made-up.forged-signature`,
    });

    const digest = await interrupt(page("u-1"));

    expect(digest.startsWith("NEXT_REDIRECT;")).toBe(true);
  });

  it.each([
    ["the user role", "user"],
    ["no role", null],
  ])("is a 404 for a signed-in user with %s", async (_label, role) => {
    const { grace } = await userWithSessions();
    await signedIn(role);

    expect(await interrupt(page(grace.user.id))).toBe(NOT_FOUND);
  });

  it("is a 404 for an unknown user", async () => {
    await signedIn("admin");

    expect(await interrupt(page("no-such-user"))).toBe(NOT_FOUND);
  });

  it("shows an admin the user's active sessions, never their tokens", async () => {
    const { grace, tokens, liveId, expiredId } = await userWithSessions();
    await signedIn("admin");

    const html = renderToStaticMarkup(await page(grace.user.id));

    expect(html).toContain("Grace Hopper");
    expect(html).toContain(grace.user.email);
    expect(html).toContain('href="/admin"');
    expect(html).toContain("Firefox on Windows");
    // The test session plus the Firefox one; the expired one is left out.
    expect(html).toContain("Signed in on 2 devices or browsers.");
    expect(html).toContain(`data-session="${liveId}"`);
    expect(html).not.toContain(expiredId);
    expect(html).toContain("Sign out everywhere");
    for (const token of tokens) expect(html).not.toContain(token);
  });

  it("offers no button on the admin's own page", async () => {
    const admin = await signedIn("admin", "Root Admin");

    const html = renderToStaticMarkup(await page(admin.user.id));

    expect(html).toContain("This is your account.");
    expect(html).not.toContain("Sign out everywhere");
    expect(html).not.toContain(admin.session.token);
  });
});
