import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  member as memberTable,
  organization as organizationTable,
  session as sessionTable,
} from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";

// The actions run against the app's real `auth` instance on a PGlite
// database, so these tests prove the permission checks the app and Better
// Auth apply, not a mock of them.

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const requestHeaders = vi.hoisted(() => ({ current: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => requestHeaders.current,
}));

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ refresh }));

const testDb = vi.hoisted(() => ({ current: undefined as TestDb | undefined }));
vi.mock("@/lib/db", async () => {
  const { createTestDb } = await import("@/lib/db/test-utils");
  testDb.current = await createTestDb();
  return { db: testDb.current };
});

vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
vi.stubEnv("BETTER_AUTH_SECRET", "member-actions-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { removeMember, transferOwnership, updateMemberRole } =
  await import("./actions");
const { UnauthorizedError } = await import("@/lib/session");
const { createTestSession } = await import("@/lib/auth-test-utils");

function database(): TestDb {
  if (!testDb.current) throw new Error("test database was not created");
  return testDb.current;
}

type Person = {
  userId: string;
  sessionId: string;
  memberId: string;
  headers: Headers;
};

/** A user with a membership in `organizationId` and that as active organization. */
async function person(organizationId: string, role: string): Promise<Person> {
  const login = await createTestSession(database(), {
    email: `${role}-${crypto.randomUUID()}@example.test`,
    name: `${role} user`,
  });
  const memberId = crypto.randomUUID();
  await database().insert(memberTable).values({
    id: memberId,
    organizationId,
    userId: login.user.id,
    role,
    createdAt: new Date(),
  });
  await database()
    .update(sessionTable)
    .set({ activeOrganizationId: organizationId })
    .where(eq(sessionTable.id, login.session.id));
  return {
    userId: login.user.id,
    sessionId: login.session.id,
    memberId,
    headers: login.headers,
  };
}

/** An organization with an owner, an admin and two members. */
async function team() {
  const organizationId = crypto.randomUUID();
  await database()
    .insert(organizationTable)
    .values({
      id: organizationId,
      name: "Acme Labs",
      slug: `acme-${organizationId.slice(0, 8)}`,
      createdAt: new Date(),
    });
  return {
    organizationId,
    owner: await person(organizationId, "owner"),
    admin: await person(organizationId, "admin"),
    member: await person(organizationId, "member"),
    other: await person(organizationId, "member"),
  };
}

function actAs(user: Person) {
  requestHeaders.current = user.headers;
}

async function roleOf(memberId: string) {
  const [row] = await database()
    .select({ role: memberTable.role })
    .from(memberTable)
    .where(eq(memberTable.id, memberId));
  return row?.role ?? null;
}

const NOT_ALLOWED = {
  ok: false,
  error: "Your role in this organization doesn't allow that.",
};

beforeEach(() => {
  requestHeaders.current = new Headers();
  refresh.mockClear();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe("member actions", () => {
  it.each([
    ["removeMember", () => removeMember("m-1")],
    ["updateMemberRole", () => updateMemberRole("m-1", "admin")],
    ["transferOwnership", () => transferOwnership("m-1")],
  ])("%s rejects a signed-out request", async (_name, action) => {
    await expect(action()).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("rejects a forged session cookie", async () => {
    requestHeaders.current = new Headers({
      cookie: `${SESSION_COOKIE_NAME}=made-up.forged-signature`,
    });

    await expect(removeMember("m-1")).rejects.toBeInstanceOf(UnauthorizedError);
  });

  describe("as a member", () => {
    it("cannot remove members", async () => {
      const { member, other, admin } = await team();
      actAs(member);

      expect(await removeMember(other.memberId)).toEqual(NOT_ALLOWED);
      expect(await removeMember(admin.memberId)).toEqual(NOT_ALLOWED);

      expect(await roleOf(other.memberId)).toBe("member");
      expect(await roleOf(admin.memberId)).toBe("admin");
      expect(refresh).not.toHaveBeenCalled();
    });

    it("cannot change roles", async () => {
      const { member, other } = await team();
      actAs(member);

      expect(await updateMemberRole(other.memberId, "admin")).toEqual(
        NOT_ALLOWED,
      );
      expect(await updateMemberRole(member.memberId, "admin")).toEqual(
        NOT_ALLOWED,
      );

      expect(await roleOf(other.memberId)).toBe("member");
      expect(await roleOf(member.memberId)).toBe("member");
    });

    it("cannot transfer ownership", async () => {
      const { member, owner } = await team();
      actAs(member);

      expect(await transferOwnership(member.memberId)).toEqual(NOT_ALLOWED);
      expect(await roleOf(owner.memberId)).toBe("owner");
    });
  });

  describe("as an admin", () => {
    it("removes a member", async () => {
      const { admin, other } = await team();
      actAs(admin);

      expect(await removeMember(other.memberId)).toEqual({ ok: true });

      expect(await roleOf(other.memberId)).toBeNull();
      expect(refresh).toHaveBeenCalledOnce();
    });

    it("changes a member's role both ways", async () => {
      const { admin, member } = await team();
      actAs(admin);

      expect(await updateMemberRole(member.memberId, "admin")).toEqual({
        ok: true,
      });
      expect(await roleOf(member.memberId)).toBe("admin");
      expect(await updateMemberRole(member.memberId, "member")).toEqual({
        ok: true,
      });
      expect(await roleOf(member.memberId)).toBe("member");
    });

    it("cannot remove the owner", async () => {
      const { admin, owner } = await team();
      actAs(admin);

      expect(await removeMember(owner.memberId)).toEqual({
        ok: false,
        error: "Only an owner can change or remove an owner.",
      });
      expect(await roleOf(owner.memberId)).toBe("owner");
    });

    it("cannot change the owner's role", async () => {
      const { admin, owner } = await team();
      actAs(admin);

      expect(await updateMemberRole(owner.memberId, "member")).toEqual({
        ok: false,
        error: "Only an owner can change or remove an owner.",
      });
      expect(await roleOf(owner.memberId)).toBe("owner");
    });

    it("cannot transfer ownership", async () => {
      const { admin, member, owner } = await team();
      actAs(admin);

      expect(await transferOwnership(member.memberId)).toEqual(NOT_ALLOWED);
      expect(await roleOf(member.memberId)).toBe("member");
      expect(await roleOf(owner.memberId)).toBe("owner");
    });

    it("never gives the owner role through a role change", async () => {
      const { admin, member } = await team();
      actAs(admin);

      expect(await updateMemberRole(member.memberId, "owner")).toEqual({
        ok: false,
        error: "Choose a role.",
      });
      expect(await roleOf(member.memberId)).toBe("member");
    });

    it("cannot touch a member of another organization", async () => {
      const first = await team();
      const second = await team();
      actAs(first.admin);

      expect(await removeMember(second.member.memberId)).toEqual({
        ok: false,
        error: "That person is no longer a member of this organization.",
      });
      expect(await updateMemberRole(second.member.memberId, "admin")).toEqual({
        ok: false,
        error: "That person is no longer a member of this organization.",
      });
      expect(await roleOf(second.member.memberId)).toBe("member");
    });

    it("cannot remove themselves here", async () => {
      const { admin } = await team();
      actAs(admin);

      expect(await removeMember(admin.memberId)).toEqual({
        ok: false,
        error: "You can't change your own membership here.",
      });
      expect(await roleOf(admin.memberId)).toBe("admin");
    });
  });

  describe("as an owner", () => {
    it("transfers ownership and becomes an admin", async () => {
      const { owner, member } = await team();
      actAs(owner);

      expect(await transferOwnership(member.memberId)).toEqual({ ok: true });

      expect(await roleOf(member.memberId)).toBe("owner");
      expect(await roleOf(owner.memberId)).toBe("admin");
      expect(refresh).toHaveBeenCalledOnce();
    });

    it("no longer has owner powers after transferring", async () => {
      const { owner, member, admin } = await team();
      actAs(owner);
      await transferOwnership(member.memberId);

      expect(await transferOwnership(admin.memberId)).toEqual(NOT_ALLOWED);
      expect(await removeMember(member.memberId)).toEqual({
        ok: false,
        error: "Only an owner can change or remove an owner.",
      });
      expect(await roleOf(member.memberId)).toBe("owner");
    });

    it("cannot transfer ownership to themselves", async () => {
      const { owner } = await team();
      actAs(owner);

      expect(await transferOwnership(owner.memberId)).toEqual({
        ok: false,
        error: "You can't change your own membership here.",
      });
      expect(await roleOf(owner.memberId)).toBe("owner");
    });

    it("can remove an admin", async () => {
      const { owner, admin } = await team();
      actAs(owner);

      expect(await removeMember(admin.memberId)).toEqual({ ok: true });
      expect(await roleOf(admin.memberId)).toBeNull();
    });
  });

  it.each([[""], [42], [null], ["someone@example.test"]])(
    "refuses the member id %j",
    async (memberId) => {
      const { owner, member } = await team();
      actAs(owner);

      const refusal = {
        ok: false,
        error: "That person is no longer a member of this organization.",
      };
      expect(await removeMember(memberId)).toEqual(refusal);
      expect(await updateMemberRole(memberId, "admin")).toEqual(refusal);
      expect(await transferOwnership(memberId)).toEqual(refusal);
      expect(await roleOf(member.memberId)).toBe("member");
    },
  );

  it("refuses when no organization is active", async () => {
    const { member, owner } = await team();
    actAs(owner);
    await database()
      .update(sessionTable)
      .set({ activeOrganizationId: null })
      .where(eq(sessionTable.id, owner.sessionId));

    expect(await removeMember(member.memberId)).toEqual(NOT_ALLOWED);
    expect(await roleOf(member.memberId)).toBe("member");
  });
});
