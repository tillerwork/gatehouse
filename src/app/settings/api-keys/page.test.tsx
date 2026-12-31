import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TestDb } from "@/lib/db/test-utils";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";

// The page runs the real `requireSession()` and `listApiKeys()` against a
// PGlite database.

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

// The client components call `useRouter`, which needs a mounted App Router;
// `redirect` (used by `requireSession`) stays the real one.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
vi.stubEnv("BETTER_AUTH_SECRET", "api-keys-page-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { default: ApiKeysSettingsPage, metadata } = await import("./page");
const { default: SettingsPage } = await import("../page");
const { auth } = await import("@/lib/auth");
const { createTestSession } = await import("@/lib/auth-test-utils");

function database(): TestDb {
  if (!testDb.current) throw new Error("test database was not created");
  return testDb.current;
}

/** The URL a rejected `redirect()` call points to (from its digest). */
async function redirectTarget(promise: Promise<unknown>): Promise<string> {
  const error: unknown = await promise.then(
    () => {
      throw new Error("expected a redirect, but the call resolved");
    },
    (reason: unknown) => reason,
  );
  const digest = (error as { digest?: unknown }).digest;
  if (typeof digest !== "string" || !digest.startsWith("NEXT_REDIRECT;")) {
    throw error;
  }
  return digest.split(";")[2];
}

beforeEach(() => {
  requestHeaders.current = new Headers();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe("/settings/api-keys", () => {
  it("redirects a signed-out visitor to sign in", async () => {
    await expect(redirectTarget(ApiKeysSettingsPage())).resolves.toBe(
      "/sign-in?callbackURL=%2Fsettings%2Fapi-keys",
    );
  });

  it("redirects a forged session cookie", async () => {
    requestHeaders.current = new Headers({
      cookie: `${SESSION_COOKIE_NAME}=made-up.forged-signature`,
    });

    await expect(redirectTarget(ApiKeysSettingsPage())).resolves.toBe(
      "/sign-in?callbackURL=%2Fsettings%2Fapi-keys",
    );
  });

  it("lists the user's keys without the key, and offers the create form", async () => {
    const login = await createTestSession(database());
    const created = await auth.api.createApiKey({
      body: { name: "Deploy script" },
      headers: login.headers,
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await ApiKeysSettingsPage());

    expect(metadata.title).toBe("API keys · Gatehouse");
    expect(html).toContain("Deploy script");
    expect(html).toContain(`${created.start}…`);
    expect(html).not.toContain(created.key);
    expect(html).toContain("Create a key");
    expect(html).toContain("x-api-key");
  });

  it("says there are no keys for a new user", async () => {
    const login = await createTestSession(database());
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await ApiKeysSettingsPage());

    expect(html).toContain("No API keys yet.");
  });

  it("is linked from the settings page", async () => {
    const login = await createTestSession(database());
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SettingsPage());

    expect(html).toContain('href="/settings/api-keys"');
  });
});
