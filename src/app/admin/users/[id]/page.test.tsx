import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { session as sessionTable, user as userTable } from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";

// The page runs the real `requireAdmin()` and Better Auth's admin
// endpoints against a PGlite database, so these tests prove the server-side
// checks and what reaches the HTML, not a mock of them.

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
vi.stubEnv("BETTER_AUTH_SECRET", "admin-user-page-secret-".padEnd(48, "x"));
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

async function account(role: string | null, name: string) {
  const login = await createTestSession(database(), {
    name,
    email: `${name.split(" ")[0].toLowerCase()}-${crypto.randomUUID()}@example.test`,
  });
  await database()
    .update(userTable)
    .set({ role })
    .where(eq(userTable.id, login.user.id));
  return login;
}

async function tokensOf(userId: string) {
  const rows = await database()
    .select({ token: sessionTable.token })
    .from(sessionTable)
    .where(eq(sessionTable.userId, userId));
  return rows.map((row) => row.token);
}

beforeEach(() => {
  requestHeaders.current = new Headers();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe("/admin/users/[id] access", () => {
  it("sends a signed-out visitor to sign in and back", async () => {
    const digest = await interrupt(page("u-1"));

    expect(digest.split(";")[2]).toBe(
      `/sign-in?callbackURL=${encodeURIComponent("/admin/users/u-1")}`,
    );
  });

  it("is a 404 for a user without the admin role", async () => {
    const grace = await account("user", "Grace Hopper");
    const ada = await account("user", "Ada Lovelace");
    requestHeaders.current = ada.headers;

    await expect(interrupt(page(grace.user.id))).resolves.toBe(NOT_FOUND);
  });

  it("is a 404 for an unknown user", async () => {
    const admin = await account("admin", "Root Admin");
    requestHeaders.current = admin.headers;

    await expect(interrupt(page("no-such-user"))).resolves.toBe(NOT_FOUND);
  });
});

describe("/admin/users/[id] content", () => {
  it("shows the user's sessions and the sign-out button, never a token", async () => {
    const grace = await account("user", "Grace Hopper");
    await database()
      .update(sessionTable)
      .set({
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
      })
      .where(eq(sessionTable.userId, grace.user.id));
    const admin = await account("admin", "Root Admin");
    requestHeaders.current = admin.headers;

    const html = renderToStaticMarkup(await page(grace.user.id));

    expect(html).toMatch(/<h1[^>]*>Grace Hopper<\/h1>/);
    expect(html).toContain("Signed in on 1 device.");
    expect(html).toContain("Firefox on Windows");
    expect(html).toContain("Last active");
    expect(html).toContain("Expires");
    expect(html).toContain(">Sign out everywhere<");
    expect(html).toContain('href="/admin"');
    for (const token of await tokensOf(grace.user.id)) {
      expect(html).not.toContain(token);
    }
  });

  it("leaves expired sessions out", async () => {
    const grace = await account("user", "Grace Hopper");
    await database()
      .update(sessionTable)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(sessionTable.userId, grace.user.id));
    const admin = await account("admin", "Root Admin");
    requestHeaders.current = admin.headers;

    const html = renderToStaticMarkup(await page(grace.user.id));

    expect(html).toContain("Not signed in anywhere.");
    expect(html).not.toContain("data-session=");
  });

  it("offers no sign-out on the admin's own page", async () => {
    const admin = await account("admin", "Root Admin");
    requestHeaders.current = admin.headers;

    const html = renderToStaticMarkup(await page(admin.user.id));

    expect(html).toContain("These are your own sessions.");
    expect(html).not.toContain(">Sign out everywhere<");
  });
});
