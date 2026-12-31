import { eq } from "drizzle-orm";
import {
  isValidElement,
  Suspense,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { user as userTable } from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";

// The admin layout and page run the real `requireAdmin()` against a PGlite
// database, so these tests prove the server-side role check, not a mock.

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
vi.stubEnv("BETTER_AUTH_SECRET", "admin-page-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { default: AdminLayout } = await import("./layout");
const { default: AdminPage } = await import("./page");
const { RequireAdmin } = await import("@/components/require-admin");
const { createTestSession } = await import("@/lib/auth-test-utils");
const { ADMIN_PAGE_SIZE } = await import("@/lib/admin");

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

async function redirectTarget(promise: Promise<unknown>): Promise<string> {
  const digest = await interrupt(promise);
  expect(digest.startsWith("NEXT_REDIRECT;")).toBe(true);
  return digest.split(";")[2];
}

const NOT_FOUND = "NEXT_HTTP_ERROR_FALLBACK;404";

/**
 * Finds the `RequireAdmin` gate in the layout's element tree, checks it sits
 * inside `<Suspense>` and returns a function that runs its check.
 */
function adminGate(): () => Promise<ReactNode> {
  const tree = AdminLayout({
    children: <p>secret</p>,
    params: Promise.resolve({}),
  });
  let gate: ReactElement<{ children: ReactNode }> | undefined;
  function walk(node: ReactNode, insideSuspense: boolean) {
    if (Array.isArray(node)) {
      for (const child of node) walk(child, insideSuspense);
      return;
    }
    if (!isValidElement<{ children?: ReactNode }>(node)) return;
    if (node.type === RequireAdmin) {
      expect(insideSuspense, "RequireAdmin must be inside <Suspense>").toBe(
        true,
      );
      gate = node as ReactElement<{ children: ReactNode }>;
      return;
    }
    walk(node.props.children, insideSuspense || node.type === Suspense);
  }
  walk(tree, false);
  if (!gate) throw new Error("layout does not render <RequireAdmin>");
  const props = gate.props;
  return () => RequireAdmin(props);
}

const layout = adminGate();

function page(params: Record<string, string> = {}) {
  return AdminPage({
    params: Promise.resolve({}),
    searchParams: Promise.resolve(params),
  });
}

let counter = 0;

async function signedIn(role: string | null, name = "Ada Lovelace") {
  counter += 1;
  const login = await createTestSession(database(), {
    name,
    email: `${name.split(" ")[0].toLowerCase()}-${counter}-${crypto.randomUUID().slice(0, 6)}@example.test`,
  });
  await database()
    .update(userTable)
    .set({ role })
    .where(eq(userTable.id, login.user.id));
  requestHeaders.current = login.headers;
  return login;
}

beforeEach(() => {
  requestHeaders.current = new Headers();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

const SIGN_IN = `/sign-in?callbackURL=${encodeURIComponent("/admin")}`;

describe("/admin access", () => {
  it("sends a signed-out visitor to sign in (layout and page)", async () => {
    await expect(redirectTarget(layout())).resolves.toBe(SIGN_IN);
    await expect(redirectTarget(page())).resolves.toBe(SIGN_IN);
  });

  it("does not trust a forged session cookie", async () => {
    requestHeaders.current = new Headers({
      cookie: `${SESSION_COOKIE_NAME}=made-up.forged-signature`,
    });

    await expect(redirectTarget(layout())).resolves.toBe(SIGN_IN);
    await expect(redirectTarget(page())).resolves.toBe(SIGN_IN);
  });

  it.each([
    ["the user role", "user"],
    ["no role (an account from before roles)", null],
    ["a made-up role", "superuser"],
  ])("refuses a signed-in user with %s (404)", async (_label, role) => {
    await signedIn(role);

    await expect(interrupt(layout())).resolves.toBe(NOT_FOUND);
    await expect(interrupt(page())).resolves.toBe(NOT_FOUND);
  });

  it("renders for an admin", async () => {
    await signedIn("admin");

    const layoutHtml = renderToStaticMarkup(<>{await layout()}</>);
    const pageHtml = renderToStaticMarkup(await page());

    expect(layoutHtml).toContain("<p>secret</p>");
    expect(pageHtml).toMatch(/<h1[^>]*>Admin<\/h1>/);
  });
});

describe("/admin content", () => {
  it("lists users with their status and Ban / Unban buttons", async () => {
    const tag = crypto.randomUUID().slice(0, 8);
    const admin = await signedIn("admin", `Root ${tag}`);
    const grace = await createTestSession(database(), {
      name: `Grace ${tag}`,
      email: `grace-${tag}@example.test`,
    });
    const eve = await createTestSession(database(), {
      name: `Eve ${tag}`,
      email: `eve-${tag}@example.test`,
    });
    await database()
      .update(userTable)
      .set({ banned: true, banReason: "Spamming", banExpires: null })
      .where(eq(userTable.id, eve.user.id));
    requestHeaders.current = admin.headers;

    const html = renderToStaticMarkup(await page({ q: tag, field: "name" }));

    expect(html).toContain("3 users matching “" + tag + "”");
    expect(html).toContain(`href="/admin/users/${grace.user.id}"`);
    expect(html).toContain(`grace-${tag}@example.test`);
    expect(html).toContain(`aria-label="Ban Grace ${tag}"`);
    expect(html).toContain(`aria-label="Unban Eve ${tag}"`);
    expect(html).toContain("Banned until unbanned · Reason: Spamming");
    // No Ban button on the admin's own row.
    expect(html).not.toContain(`aria-label="Ban Root ${tag}"`);
    expect(html).toContain(">You<");
    expect(html).toContain(">Admin<");
  });

  it("searches by email", async () => {
    const tag = crypto.randomUUID().slice(0, 8);
    await createTestSession(database(), {
      name: "Grace Hopper",
      email: `grace-${tag}@example.test`,
    });
    await signedIn("admin");

    const html = renderToStaticMarkup(await page({ q: `grace-${tag}` }));

    expect(html).toContain("1 user matching");
    expect(html).toContain(`grace-${tag}@example.test`);
  });

  it("says so when nothing matches", async () => {
    await signedIn("admin");

    const html = renderToStaticMarkup(
      await page({ q: `nobody-${crypto.randomUUID()}` }),
    );

    expect(html).toContain("0 users matching");
    expect(html).toContain("No users found.");
  });

  it("pages through the users, keeping the search", async () => {
    const tag = crypto.randomUUID().slice(0, 8);
    for (let i = 0; i < ADMIN_PAGE_SIZE + 2; i += 1) {
      await createTestSession(database(), {
        name: `Paged ${tag} ${i}`,
        email: `paged-${tag}-${i}@example.test`,
      });
    }
    await signedIn("admin");

    const first = renderToStaticMarkup(await page({ q: `paged-${tag}` }));
    const second = renderToStaticMarkup(
      await page({ q: `paged-${tag}`, page: "2" }),
    );

    expect(first).toContain("Page 1 of 2");
    expect(first).toContain(`href="/admin?q=paged-${tag}&amp;page=2"`);
    expect(first.match(/data-user=/g)).toHaveLength(ADMIN_PAGE_SIZE);
    expect(second).toContain("Page 2 of 2");
    expect(second).toContain(`href="/admin?q=paged-${tag}"`);
    expect(second.match(/data-user=/g)).toHaveLength(2);
  });
});
