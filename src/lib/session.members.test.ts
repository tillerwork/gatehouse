import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  member as memberTable,
  organization as organizationTable,
  session as sessionTable,
} from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";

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
vi.stubEnv("BETTER_AUTH_SECRET", "session-members-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { getActiveOrganizationMembers, hasPermission } =
  await import("./session");
const { createTestSession } = await import("./auth-test-utils");

function database(): TestDb {
  if (!testDb.current) throw new Error("test database was not created");
  return testDb.current;
}

async function createOrganization() {
  const id = crypto.randomUUID();
  await database()
    .insert(organizationTable)
    .values({
      id,
      name: "Acme Labs",
      slug: `acme-${id.slice(0, 8)}`,
      createdAt: new Date(),
    });
  return id;
}

/** A user who is `role` in `organizationId`; `active` sets it on the session. */
async function join(
  organizationId: string,
  role: string,
  { name = `${role} user`, joinedAt = new Date(), active = true } = {},
) {
  const login = await createTestSession(database(), {
    name,
    email: `${role}-${crypto.randomUUID()}@example.test`,
  });
  await database().insert(memberTable).values({
    id: crypto.randomUUID(),
    organizationId,
    userId: login.user.id,
    role,
    createdAt: joinedAt,
  });
  if (active) {
    await database()
      .update(sessionTable)
      .set({ activeOrganizationId: organizationId })
      .where(eq(sessionTable.id, login.session.id));
  }
  return login;
}

beforeEach(() => {
  requestHeaders.current = new Headers();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe("hasPermission", () => {
  it("is false when nobody is signed in", async () => {
    expect(await hasPermission({ member: ["delete"] })).toBe(false);
  });

  it("checks the role in the active organization", async () => {
    const organizationId = await createOrganization();
    const owner = await join(organizationId, "owner");
    const admin = await join(organizationId, "admin");
    const member = await join(organizationId, "member");

    requestHeaders.current = owner.headers;
    expect(await hasPermission({ ownership: ["transfer"] })).toBe(true);
    expect(await hasPermission({ organization: ["delete"] })).toBe(true);

    requestHeaders.current = admin.headers;
    expect(await hasPermission({ member: ["delete", "update"] })).toBe(true);
    expect(await hasPermission({ ownership: ["transfer"] })).toBe(false);

    requestHeaders.current = member.headers;
    expect(await hasPermission({ member: ["delete"] })).toBe(false);
    expect(await hasPermission({ invitation: ["create"] })).toBe(false);
  });

  it("is false without an active organization or membership", async () => {
    const organizationId = await createOrganization();
    const idle = await join(organizationId, "owner", { active: false });
    requestHeaders.current = idle.headers;
    expect(await hasPermission({ member: ["delete"] })).toBe(false);

    const stranger = await createTestSession(database(), {
      email: `stranger-${crypto.randomUUID()}@example.test`,
    });
    requestHeaders.current = stranger.headers;
    expect(await hasPermission({ member: ["delete"] }, organizationId)).toBe(
      false,
    );
  });
});

describe("getActiveOrganizationMembers", () => {
  it("is empty when nobody is signed in or nothing is active", async () => {
    expect(await getActiveOrganizationMembers()).toEqual([]);

    const organizationId = await createOrganization();
    requestHeaders.current = (
      await join(organizationId, "member", { active: false })
    ).headers;
    expect(await getActiveOrganizationMembers()).toEqual([]);
  });

  it("lists the active organization's members, owners first", async () => {
    const organizationId = await createOrganization();
    const day = 24 * 60 * 60 * 1000;
    await join(organizationId, "admin", {
      name: "Ada",
      joinedAt: new Date(Date.now() - 3 * day),
    });
    await join(organizationId, "owner", {
      name: "Olive",
      joinedAt: new Date(Date.now() - 2 * day),
    });
    const member = await join(organizationId, "member", {
      name: "Mia",
      joinedAt: new Date(Date.now() - day),
    });
    // Someone in another organization never shows up.
    await join(await createOrganization(), "owner", { name: "Elsewhere" });
    requestHeaders.current = member.headers;

    const members = await getActiveOrganizationMembers();

    expect(members.map(({ name, role }) => [name, role])).toEqual([
      ["Olive", "owner"],
      ["Ada", "admin"],
      ["Mia", "member"],
    ]);
    expect(members[2]).toMatchObject({
      userId: member.user.id,
      email: member.user.email,
    });
    expect(Object.keys(members[0]).sort()).toEqual([
      "createdAt",
      "email",
      "id",
      "name",
      "role",
      "userId",
    ]);
  });
});
