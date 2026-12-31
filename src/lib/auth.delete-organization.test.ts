import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  invitation as invitationTable,
  member as memberTable,
  organization as organizationTable,
  session as sessionTable,
} from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { NOT_ALLOWED_TO_DELETE, NOT_A_MEMBER } from "@/lib/delete-organization";
import { createMemoryMailer } from "@/lib/mail/memory";
import { nextTestClientIp } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves deleting an organization through real HTTP requests to Better
 * Auth's `/organization/delete` on a PGlite database: an owner deletes it
 * with its members and invitations, and every session that had it active
 * (the owner's, other members', other devices) no longer does; admins and
 * members get 403 and nothing changes; non-members and signed-out requests
 * are refused; other organizations are untouched.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "delete-org-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");
const { createTestAuth, createTestSession } = await import("./auth-test-utils");

let db: TestDb;
let auth: ReturnType<typeof createAuth>;

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db, { mailer: createMemoryMailer() });
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

let counter = 0;

type User = { userId: string; cookie: string };

async function signIn(name: string): Promise<User> {
  counter += 1;
  const login = await createTestSession(db, {
    email: `${name.toLowerCase()}-${counter}@example.test`,
    name,
    emailVerified: true,
  });
  return { userId: login.user.id, cookie: login.headers.get("cookie") ?? "" };
}

/** A second signed-in session (another device) for the same user. */
async function otherDevice(user: User): Promise<User> {
  const { test } = await createTestAuth(db).$context;
  const login = await test.login({ userId: user.userId });
  return { userId: user.userId, cookie: login.headers.get("cookie") ?? "" };
}

function post(path: string, user: User | null, body: unknown) {
  return auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      method: "POST",
      headers: {
        origin: BASE_URL,
        "x-forwarded-for": nextTestClientIp(),
        "content-type": "application/json",
        ...(user ? { cookie: user.cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
}

function get(path: string, user: User) {
  return auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      headers: { "x-forwarded-for": nextTestClientIp(), cookie: user.cookie },
    }),
  );
}

async function addMember(organizationId: string, user: User, role: string) {
  await db.insert(memberTable).values({
    id: crypto.randomUUID(),
    organizationId,
    userId: user.userId,
    role,
    createdAt: new Date(),
  });
}

async function setActive(user: User, organizationId: string) {
  const response = await post("/organization/set-active", user, {
    organizationId,
  });
  expect(response.status).toBe(200);
}

async function activeOrganizationOf(user: User) {
  const response = await get("/get-session", user);
  const body = (await response.json()) as {
    session: { activeOrganizationId?: string | null };
  } | null;
  return body?.session.activeOrganizationId ?? null;
}

function deleteOrganization(user: User | null, organizationId: string) {
  return post("/organization/delete", user, { organizationId });
}

async function createOrganization(owner: User, name: string) {
  counter += 1;
  const response = await post("/organization/create", owner, {
    name,
    slug: `org-${counter}`,
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { id: string }).id;
}

/**
 * An organization with an owner, an admin and a member, each active in it,
 * and one pending invitation.
 */
async function team() {
  const owner = await signIn("Olive");
  const organizationId = await createOrganization(owner, "Acme Labs");
  const admin = await signIn("Adam");
  const member = await signIn("Mia");
  await addMember(organizationId, admin, "admin");
  await addMember(organizationId, member, "member");
  await setActive(admin, organizationId);
  await setActive(member, organizationId);

  counter += 1;
  const invited = await post("/organization/invite-member", owner, {
    organizationId,
    email: `invitee-${counter}@example.test`,
    role: "member",
  });
  expect(invited.status).toBe(200);
  return { organizationId, owner, admin, member };
}

async function rowsOf(organizationId: string) {
  const [organizations, members, invitations, activeSessions] =
    await Promise.all([
      db
        .select({ id: organizationTable.id })
        .from(organizationTable)
        .where(eq(organizationTable.id, organizationId)),
      db
        .select({ id: memberTable.id })
        .from(memberTable)
        .where(eq(memberTable.organizationId, organizationId)),
      db
        .select({ id: invitationTable.id })
        .from(invitationTable)
        .where(eq(invitationTable.organizationId, organizationId)),
      db
        .select({ id: sessionTable.id })
        .from(sessionTable)
        .where(eq(sessionTable.activeOrganizationId, organizationId)),
    ]);
  return {
    organizations: organizations.length,
    members: members.length,
    invitations: invitations.length,
    activeSessions: activeSessions.length,
  };
}

describe("deleting an organization", () => {
  it("lets an owner delete it with its members and invitations", async () => {
    const org = await team();
    expect(await rowsOf(org.organizationId)).toEqual({
      organizations: 1,
      members: 3,
      invitations: 1,
      activeSessions: 3,
    });

    const response = await deleteOrganization(org.owner, org.organizationId);

    expect(response.status).toBe(200);
    expect(await rowsOf(org.organizationId)).toEqual({
      organizations: 0,
      members: 0,
      invitations: 0,
      activeSessions: 0,
    });
  });

  it("clears the active organization of every session that had it", async () => {
    const org = await team();
    const ownerLaptop = await otherDevice(org.owner);
    await setActive(ownerLaptop, org.organizationId);
    // A member who is active in another organization keeps that one.
    const elsewhere = await signIn("Eve");
    await addMember(org.organizationId, elsewhere, "member");
    const otherOrganizationId = await createOrganization(elsewhere, "Other");

    expect(
      (await deleteOrganization(org.owner, org.organizationId)).status,
    ).toBe(200);

    for (const user of [org.owner, ownerLaptop, org.admin, org.member]) {
      expect(await activeOrganizationOf(user)).toBeNull();
    }
    expect(await activeOrganizationOf(elsewhere)).toBe(otherOrganizationId);
    // Former members cannot reach it or make it active again.
    for (const user of [org.admin, org.member]) {
      expect(
        (
          await get(
            `/organization/list-members?organizationId=${org.organizationId}`,
            user,
          )
        ).status,
      ).not.toBe(200);
      expect(
        (
          await post("/organization/set-active", user, {
            organizationId: org.organizationId,
          })
        ).status,
      ).not.toBe(200);
      const organizations = (await (
        await get("/organization/list", user)
      ).json()) as { id: string }[];
      expect(organizations.map((o) => o.id)).not.toContain(org.organizationId);
    }
  });

  it.each(["admin", "member"] as const)(
    "refuses a %s with 403 and changes nothing",
    async (who) => {
      const org = await team();
      const before = await rowsOf(org.organizationId);

      const response = await deleteOrganization(org[who], org.organizationId);

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        code: NOT_ALLOWED_TO_DELETE,
      });
      expect(await rowsOf(org.organizationId)).toEqual(before);
      expect(await activeOrganizationOf(org[who])).toBe(org.organizationId);
      expect(await activeOrganizationOf(org.owner)).toBe(org.organizationId);
    },
  );

  it("refuses someone who is not a member and changes nothing", async () => {
    const org = await team();
    const stranger = await signIn("Sam");
    const before = await rowsOf(org.organizationId);

    const response = await deleteOrganization(stranger, org.organizationId);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: NOT_A_MEMBER });
    expect(await rowsOf(org.organizationId)).toEqual(before);
  });

  it("refuses a signed-out request and changes nothing", async () => {
    const org = await team();
    const before = await rowsOf(org.organizationId);

    const response = await deleteOrganization(null, org.organizationId);

    expect(response.status).toBe(401);
    expect(await rowsOf(org.organizationId)).toEqual(before);
  });

  it("leaves the owner's other organizations and their members alone", async () => {
    const org = await team();
    const keptId = await createOrganization(org.owner, "Kept");
    await addMember(keptId, org.admin, "member");
    await setActive(org.owner, org.organizationId);

    expect(
      (await deleteOrganization(org.owner, org.organizationId)).status,
    ).toBe(200);

    expect(await rowsOf(keptId)).toMatchObject({
      organizations: 1,
      members: 2,
    });
    const [kept] = await db
      .select({ role: memberTable.role })
      .from(memberTable)
      .where(
        and(
          eq(memberTable.organizationId, keptId),
          eq(memberTable.userId, org.owner.userId),
        ),
      );
    expect(kept?.role).toBe("owner");
  });
});
