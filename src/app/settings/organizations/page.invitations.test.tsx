import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  invitation as invitationTable,
  member as memberTable,
  organization as organizationTable,
  session as sessionTable,
} from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";

// The page runs the real `requireSession()` and
// `getActiveOrganizationInvitations()` against a PGlite database, so these
// tests prove who sees the pending invitations, not a mock.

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
vi.stubEnv("BETTER_AUTH_SECRET", "org-invitations-page-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { default: OrganizationsSettingsPage } = await import("./page");
const { createTestSession } = await import("@/lib/auth-test-utils");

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

const HOUR = 60 * 60 * 1000;

/**
 * An organization with a signed-in `role` whose active organization it is,
 * an owner who sent four invitations (two pending, one of them expired, one
 * cancelled and one accepted), and the viewer's request headers set.
 */
async function organizationWithInvitations(role: string) {
  const orgId = crypto.randomUUID();
  await database()
    .insert(organizationTable)
    .values({
      id: orgId,
      name: "Vandelay",
      slug: `vandelay-${orgId.slice(0, 8)}`,
      createdAt: new Date(),
    });
  const owner = await createTestSession(database(), {
    name: "Olive Owner",
    email: `olive-${crypto.randomUUID()}@example.test`,
  });
  await database().insert(memberTable).values({
    id: crypto.randomUUID(),
    organizationId: orgId,
    userId: owner.user.id,
    role: "owner",
    createdAt: new Date(),
  });
  const viewer =
    role === "owner"
      ? owner
      : await createTestSession(database(), {
          name: `${role} user`,
          email: `${role}-${crypto.randomUUID()}@example.test`,
        });
  if (viewer !== owner) {
    await database().insert(memberTable).values({
      id: crypto.randomUUID(),
      organizationId: orgId,
      userId: viewer.user.id,
      role,
      createdAt: new Date(),
    });
  }
  const invite = (email: string, status: string, expiresIn: number) => ({
    id: crypto.randomUUID(),
    organizationId: orgId,
    email,
    role: "admin",
    status,
    inviterId: owner.user.id,
    expiresAt: new Date(Date.now() + expiresIn),
    createdAt: new Date(),
  });
  await database()
    .insert(invitationTable)
    .values([
      invite("fresh@example.test", "pending", 24 * HOUR),
      invite("stale@example.test", "pending", -HOUR),
      invite("gone@example.test", "canceled", 24 * HOUR),
      invite("joined@example.test", "accepted", 24 * HOUR),
    ]);
  await database()
    .update(sessionTable)
    .set({ activeOrganizationId: orgId })
    .where(eq(sessionTable.id, viewer.session.id));
  requestHeaders.current = viewer.headers;
  return { owner };
}

describe("/settings/organizations pending invitations", () => {
  it("shows owners the pending invitations, expired ones marked", async () => {
    const { owner } = await organizationWithInvitations("owner");

    const html = renderToStaticMarkup(await OrganizationsSettingsPage());

    expect(html).toContain("Pending invitations to Vandelay");
    expect(html).toContain("fresh@example.test");
    expect(html).toMatch(/stale@example\.test[^]*?>Expired</);
    expect(html).not.toContain("gone@example.test");
    expect(html).not.toContain("joined@example.test");
    expect(html).toContain(`Invited by Olive Owner (${owner.user.email})`);
    expect(html).toContain(
      'aria-label="Cancel the invitation for fresh@example.test"',
    );
  });

  it("shows them to admins too", async () => {
    await organizationWithInvitations("admin");

    const html = renderToStaticMarkup(await OrganizationsSettingsPage());

    expect(html).toContain("Pending invitations to Vandelay");
    expect(html).toContain("fresh@example.test");
  });

  it("hides them from a plain member", async () => {
    await organizationWithInvitations("member");

    const html = renderToStaticMarkup(await OrganizationsSettingsPage());

    expect(html).toContain("Vandelay");
    expect(html).not.toContain("Pending invitations");
    expect(html).not.toContain("fresh@example.test");
    expect(html).not.toContain("Cancel the invitation");
  });

  it("shows nothing when no organization is active", async () => {
    const login = await createTestSession(database(), {
      email: `new-${crypto.randomUUID()}@example.test`,
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await OrganizationsSettingsPage());

    expect(html).not.toContain("Pending invitations");
  });
});
