import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { account as accountTable } from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";

// The page runs the real `requireSession()` and `getLinkedAccounts()`
// against a PGlite database; only the browser-side pieces are stubbed.

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const requestHeaders = vi.hoisted(() => ({ current: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => requestHeaders.current,
}));

// `redirect` stays real so the redirect can be checked; the client list
// reads the query string and the settings page's danger zone uses the
// router, both of which need the App Router outside of tests.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));

const testDb = vi.hoisted(() => ({ current: undefined as TestDb | undefined }));
vi.mock("@/lib/db", async () => {
  const { createTestDb } = await import("@/lib/db/test-utils");
  testDb.current = await createTestDb();
  return { db: testDb.current };
});

vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
vi.stubEnv("BETTER_AUTH_SECRET", "accounts-page-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");
vi.stubEnv("GITHUB_CLIENT_ID", "gh-id");
vi.stubEnv("GITHUB_CLIENT_SECRET", "gh-secret");
vi.stubEnv("GOOGLE_CLIENT_ID", "");
vi.stubEnv("GOOGLE_CLIENT_SECRET", "");

const { default: AccountsSettingsPage } = await import("./page");
const { default: SettingsPage } = await import("../page");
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

async function signInWith(...providerIds: string[]) {
  const login = await createTestSession(database(), {
    email: `page-${crypto.randomUUID()}@example.test`,
  });
  for (const providerId of providerIds) {
    await database()
      .insert(accountTable)
      .values({
        id: crypto.randomUUID(),
        accountId: crypto.randomUUID(),
        providerId,
        userId: login.user.id,
        accessToken: `secret-token-${providerId}`,
        updatedAt: new Date(),
      });
  }
  requestHeaders.current = login.headers;
  return login;
}

/** The text of the `<li>` for `providerId` in the rendered page. */
function rowText(html: string, providerId: string): string {
  const match = html.match(
    new RegExp(`<li[^>]*data-provider="${providerId}"[^>]*>(.*?)</li>`),
  );
  if (!match) throw new Error(`no ${providerId} row`);
  return match[1]
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

beforeEach(() => {
  requestHeaders.current = new Headers();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe("/settings/accounts", () => {
  it("redirects a signed-out visitor to sign in and back", async () => {
    await expect(redirectTarget(AccountsSettingsPage())).resolves.toBe(
      `/sign-in?callbackURL=${encodeURIComponent("/settings/accounts")}`,
    );
  });

  it("redirects a forged session cookie", async () => {
    requestHeaders.current = new Headers({
      cookie: `${SESSION_COOKIE_NAME}=made-up.forged-signature`,
    });

    await expect(redirectTarget(AccountsSettingsPage())).resolves.toMatch(
      /^\/sign-in/,
    );
  });

  it("lists linked methods with Unlink and others with Link", async () => {
    await signInWith("credential", "github");

    const html = renderToStaticMarkup(await AccountsSettingsPage());

    expect(html).toContain("Sign-in methods");
    expect(html).toContain("2 of 2 linked.");
    expect(rowText(html, "credential")).toBe("Email and password Linked");
    expect(rowText(html, "github")).toBe("GitHub Linked Unlink GitHub");
    // Google is not configured, so it is neither listed nor linkable.
    expect(html).not.toContain('data-provider="google"');
    expect(html).not.toContain("secret-token");
  });

  it("offers Link for a configured provider that is not linked", async () => {
    await signInWith("credential");

    const html = renderToStaticMarkup(await AccountsSettingsPage());

    expect(rowText(html, "github")).toBe("GitHub Not linked Link GitHub");
  });

  it("disables Unlink on the last method and explains why", async () => {
    await signInWith("github");

    const html = renderToStaticMarkup(await AccountsSettingsPage());

    expect(html).toMatch(
      /<button[^>]*disabled=""[^>]*>Unlink GitHub<\/button>/,
    );
    expect(html).toContain("You can&#x27;t remove your only sign-in method.");
  });

  it("is linked from the settings page", async () => {
    await signInWith("credential");

    const html = renderToStaticMarkup(await SettingsPage());

    expect(html).toContain('href="/settings/accounts"');
  });
});
