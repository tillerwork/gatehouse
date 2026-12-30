import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { member as memberTable } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { ONLY_OWNER_CANNOT_LEAVE } from "@/lib/leave-organization";
import { createMemoryMailer } from "@/lib/mail/memory";
import { nextTestClientIp } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves leaving an organization through real HTTP requests to Better
 * Auth's `/organization/leave` on a PGlite database: members and admins
 * can leave and lose access (also from another session that still points
 * at the organization), the only owner cannot and nothing changes, an
 * owner can once there is another owner, and non-members and signed-out
 * requests are refused.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "leave-org-test-secret-".padEnd(48, "x"));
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

async function membershipOf(organizationId: string, user: User) {
  const [row] = await db
    .select({ role: memberTable.role })
    .from(memberTable)
    .where(
      and(
        eq(memberTable.organizationId, organizationId),
        eq(memberTable.userId, user.userId),
      ),
    );
  return row?.role ?? null;
}

async function activeOrganizationOf(user: User) {
  const response = await get("/get-session", user);
  const body = (await response.json()) as {
    session: { activeOrganizationId?: string | null };
  } | null;
  return body?.session.activeOrganizationId ?? null;
}

async function setActive(user: User, organizationId: string) {
  const response = await post("/organization/set-active", user, {
    organizationId,
  });
  expect(response.status).toBe(200);
}

function leave(user: User | null, organizationId: string) {
  return post("/organization/leave", user, { organizationId });
}

function listMembers(user: User, organizationId: string) {
  return get(
    `/organization/list-members?organizationId=${encodeURIComponent(organizationId)}`,
    user,
  );
}

/** An organization with one owner, an admin and a member, each active in it. */
async function team() {
  const owner = await signIn("Olive");
  counter += 1;
  const created = await post("/organization/create", owner, {
    name: "Acme Labs",
    slug: `acme-${counter}`,
  });
  expect(created.status).toBe(200);
  const { id: organizationId } = (await created.json()) as { id: string };

  const admin = await signIn("Adam");
  const member = await signIn("Mia");
  await addMember(organizationId, admin, "admin");
  await addMember(organizationId, member, "member");
  await setActive(admin, organizationId);
  await setActive(member, organizationId);
  return { organizationId, owner, admin, member };
}

describe("leaving an organization", () => {
  it.each(["member", "admin"] as const)(
    "lets a %s leave, clears the active organization and ends their access",
    async (who) => {
      const org = await team();
      const user = org[who];
      expect(await activeOrganizationOf(user)).toBe(org.organizationId);

      const response = await leave(user, org.organizationId);

      expect(response.status).toBe(200);
      expect(await membershipOf(org.organizationId, user)).toBeNull();
      expect(await activeOrganizationOf(user)).toBeNull();
      expect((await listMembers(user, org.organizationId)).status).toBe(403);
      const organizations = (await (
        await get("/organization/list", user)
      ).json()) as { id: string }[];
      expect(organizations.map((o) => o.id)).not.toContain(org.organizationId);
      // The owner is untouched.
      expect(await membershipOf(org.organizationId, org.owner)).toBe("owner");
    },
  );

  it("ends access from another session that still has the organization active", async () => {
    const org = await team();
    // The same member signed in on a second device, also active in it.
    const { test } = await createTestAuth(db).$context;
    const login = await test.login({ userId: org.member.userId });
    const otherDevice = {
      userId: org.member.userId,
      cookie: login.headers.get("cookie") ?? "",
    };
    await setActive(otherDevice, org.organizationId);

    expect((await leave(org.member, org.organizationId)).status).toBe(200);

    expect((await listMembers(otherDevice, org.organizationId)).status).toBe(
      403,
    );
    expect(
      (await get("/organization/get-active-member-role", otherDevice)).status,
    ).not.toBe(200);
  });

  it("refuses the only owner and changes nothing", async () => {
    const org = await team();

    const response = await leave(org.owner, org.organizationId);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: ONLY_OWNER_CANNOT_LEAVE,
    });
    expect(await membershipOf(org.organizationId, org.owner)).toBe("owner");
    expect(await activeOrganizationOf(org.owner)).toBe(org.organizationId);
    expect((await listMembers(org.owner, org.organizationId)).status).toBe(200);
  });

  it("lets an owner leave once there is another owner", async () => {
    const org = await team();
    await db
      .update(memberTable)
      .set({ role: "owner" })
      .where(
        and(
          eq(memberTable.organizationId, org.organizationId),
          eq(memberTable.userId, org.admin.userId),
        ),
      );

    const response = await leave(org.owner, org.organizationId);

    expect(response.status).toBe(200);
    expect(await membershipOf(org.organizationId, org.owner)).toBeNull();
    expect(await membershipOf(org.organizationId, org.admin)).toBe("owner");
  });

  it("gives a user who is not a member an error and changes nothing", async () => {
    const org = await team();
    const outsider = await signIn("Otto");

    const response = await leave(outsider, org.organizationId);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "MEMBER_NOT_FOUND" });
    expect(await membershipOf(org.organizationId, org.member)).toBe("member");
  });

  it("answers a signed-out request with 401", async () => {
    const org = await team();

    const response = await leave(null, org.organizationId);

    expect(response.status).toBe(401);
    expect(await membershipOf(org.organizationId, org.member)).toBe("member");
  });
});
