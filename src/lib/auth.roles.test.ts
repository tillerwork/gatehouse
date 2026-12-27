import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { member as memberTable } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";
import { nextTestClientIp } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves the roles in `permissions.ts` through real HTTP requests to the
 * auth handler on a PGlite database: a member cannot remove members or
 * change roles, an admin can manage members but cannot remove or demote the
 * owner or make anyone an owner, and an owner can hand ownership over.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "roles-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");
const { createTestSession } = await import("./auth-test-utils");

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

async function signIn(name: string) {
  counter += 1;
  const login = await createTestSession(db, {
    email: `${name.toLowerCase()}-${counter}@example.test`,
    name,
    emailVerified: true,
  });
  return { userId: login.user.id, cookie: login.headers.get("cookie") ?? "" };
}

type User = Awaited<ReturnType<typeof signIn>>;

function request(path: string, user: User, body: unknown) {
  return auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      method: "POST",
      headers: {
        origin: BASE_URL,
        "x-forwarded-for": nextTestClientIp(),
        "content-type": "application/json",
        cookie: user.cookie,
      },
      body: JSON.stringify(body),
    }),
  );
}

async function addMember(organizationId: string, user: User, role: string) {
  const id = crypto.randomUUID();
  await db.insert(memberTable).values({
    id,
    organizationId,
    userId: user.userId,
    role,
    createdAt: new Date(),
  });
  return id;
}

async function memberRole(id: string) {
  const [row] = await db
    .select({ role: memberTable.role })
    .from(memberTable)
    .where(eq(memberTable.id, id));
  return row?.role ?? null;
}

/** An organization with an owner, an admin and two members. */
async function team() {
  const owner = await signIn("Olive");
  counter += 1;
  const created = await request("/organization/create", owner, {
    name: "Acme Labs",
    slug: `acme-${counter}`,
  });
  expect(created.status).toBe(200);
  const org = (await created.json()) as { id: string };
  const [ownerRow] = await db
    .select({ id: memberTable.id })
    .from(memberTable)
    .where(
      and(
        eq(memberTable.organizationId, org.id),
        eq(memberTable.userId, owner.userId),
      ),
    );

  const admin = await signIn("Adam");
  const member = await signIn("Mia");
  const other = await signIn("Otto");
  return {
    organizationId: org.id,
    owner: { ...owner, memberId: ownerRow.id },
    admin: { ...admin, memberId: await addMember(org.id, admin, "admin") },
    member: { ...member, memberId: await addMember(org.id, member, "member") },
    other: { ...other, memberId: await addMember(org.id, other, "member") },
  };
}

function removeMember(by: User, organizationId: string, memberId: string) {
  return request("/organization/remove-member", by, {
    memberIdOrEmail: memberId,
    organizationId,
  });
}

function updateRole(
  by: User,
  organizationId: string,
  memberId: string,
  role: string,
) {
  return request("/organization/update-member-role", by, {
    memberId,
    role,
    organizationId,
  });
}

async function can(
  user: User,
  organizationId: string,
  permissions: Record<string, string[]>,
) {
  const response = await request("/organization/has-permission", user, {
    organizationId,
    permissions,
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { success: boolean }).success;
}

describe("organization roles", () => {
  describe("has-permission", () => {
    it("answers from the roles in permissions.ts", async () => {
      const { organizationId, owner, admin, member } = await team();

      for (const [user, expected] of [
        [owner, [true, true, true, true]],
        [admin, [true, true, false, false]],
        [member, [false, false, false, false]],
      ] as const) {
        expect([
          await can(user, organizationId, { member: ["delete"] }),
          await can(user, organizationId, { member: ["update"] }),
          await can(user, organizationId, { organization: ["delete"] }),
          await can(user, organizationId, { ownership: ["transfer"] }),
        ]).toEqual(expected);
      }
    });

    it("grants nothing to someone outside the organization", async () => {
      const { organizationId } = await team();
      const stranger = await signIn("Stranger");

      const response = await request("/organization/has-permission", stranger, {
        organizationId,
        permissions: { member: ["delete"] },
      });

      expect(response.status).toBe(401);
    });
  });

  describe("a member", () => {
    it("cannot remove other members", async () => {
      const { organizationId, member, other, admin } = await team();

      for (const target of [other, admin]) {
        const response = await removeMember(
          member,
          organizationId,
          target.memberId,
        );
        expect(response.status).toBe(401);
        expect(await memberRole(target.memberId)).not.toBeNull();
      }
    });

    it("cannot change anyone's role, including their own", async () => {
      const { organizationId, member, other } = await team();

      for (const [target, role] of [
        [other, "admin"],
        [member, "admin"],
        [member, "owner"],
      ] as const) {
        const response = await updateRole(
          member,
          organizationId,
          target.memberId,
          role,
        );
        expect(response.status).toBe(403);
      }
      expect(await memberRole(other.memberId)).toBe("member");
      expect(await memberRole(member.memberId)).toBe("member");
    });
  });

  describe("an admin", () => {
    it("can change a member's role and remove members", async () => {
      const { organizationId, admin, member, other } = await team();

      const promoted = await updateRole(
        admin,
        organizationId,
        member.memberId,
        "admin",
      );
      expect(promoted.status).toBe(200);
      expect(await memberRole(member.memberId)).toBe("admin");

      const removed = await removeMember(admin, organizationId, other.memberId);
      expect(removed.status).toBe(200);
      expect(await memberRole(other.memberId)).toBeNull();
    });

    it("cannot remove the owner", async () => {
      const { organizationId, admin, owner } = await team();

      const response = await removeMember(
        admin,
        organizationId,
        owner.memberId,
      );

      expect(response.status).toBe(400);
      expect(await memberRole(owner.memberId)).toBe("owner");
    });

    it("cannot demote the owner or make anyone an owner", async () => {
      const { organizationId, admin, owner, member } = await team();

      const demote = await updateRole(
        admin,
        organizationId,
        owner.memberId,
        "member",
      );
      const promote = await updateRole(
        admin,
        organizationId,
        member.memberId,
        "owner",
      );
      const self = await updateRole(
        admin,
        organizationId,
        admin.memberId,
        "owner",
      );

      expect([demote.status, promote.status, self.status]).toEqual([
        403, 403, 403,
      ]);
      expect(await memberRole(owner.memberId)).toBe("owner");
      expect(await memberRole(member.memberId)).toBe("member");
      expect(await memberRole(admin.memberId)).toBe("admin");
    });

    it("cannot touch members of another organization", async () => {
      const first = await team();
      const second = await team();

      const response = await removeMember(
        first.admin,
        first.organizationId,
        second.member.memberId,
      );

      expect(response.status).toBe(400);
      expect(await memberRole(second.member.memberId)).toBe("member");
    });
  });

  describe("an owner", () => {
    it("can transfer ownership and step down to admin", async () => {
      const { organizationId, owner, admin } = await team();

      const promote = await updateRole(
        owner,
        organizationId,
        admin.memberId,
        "owner",
      );
      expect(promote.status).toBe(200);
      const stepDown = await updateRole(
        owner,
        organizationId,
        owner.memberId,
        "admin",
      );
      expect(stepDown.status).toBe(200);

      expect(await memberRole(admin.memberId)).toBe("owner");
      expect(await memberRole(owner.memberId)).toBe("admin");
      // The new owner now has the owner-only permission; the old one not.
      expect(
        await can(admin, organizationId, { ownership: ["transfer"] }),
      ).toBe(true);
      expect(
        await can(owner, organizationId, { ownership: ["transfer"] }),
      ).toBe(false);
    });

    it("cannot leave the organization without an owner", async () => {
      const { organizationId, owner } = await team();

      const response = await updateRole(
        owner,
        organizationId,
        owner.memberId,
        "admin",
      );

      expect(response.status).toBe(400);
      expect(await memberRole(owner.memberId)).toBe("owner");
    });
  });
});
