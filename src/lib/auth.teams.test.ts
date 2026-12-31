import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  member as memberTable,
  team as teamTable,
  teamMember as teamMemberTable,
} from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";
import { nextTestClientIp } from "@/lib/test-client-ip";
import { INVALID_TEAM_NAME, TEAM_NAME_MAX_LENGTH } from "@/lib/teams";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves teams through real HTTP requests to Better Auth's team endpoints
 * on a PGlite database: owners and admins create, rename and delete teams
 * and change who is in them; members get 403 and nothing changes; names
 * follow `teams.ts` whoever sends them; only members of the team's own
 * organization can be added and a team of another organization cannot be
 * touched; deleting a team keeps the organization's members; removing a
 * member or deleting the organization cleans up team memberships.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "teams-test-secret-".padEnd(48, "x"));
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

async function addMember(organizationId: string, user: User, role: string) {
  await db.insert(memberTable).values({
    id: crypto.randomUUID(),
    organizationId,
    userId: user.userId,
    role,
    createdAt: new Date(),
  });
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

/** An organization with an owner, an admin and two members. */
async function organizationWithPeople() {
  const owner = await signIn("Olive");
  const organizationId = await createOrganization(owner, "Acme Labs");
  const admin = await signIn("Adam");
  const member = await signIn("Mia");
  const other = await signIn("Omar");
  await addMember(organizationId, admin, "admin");
  await addMember(organizationId, member, "member");
  await addMember(organizationId, other, "member");
  return { organizationId, owner, admin, member, other };
}

function createTeam(user: User | null, organizationId: string, name: unknown) {
  return post("/organization/create-team", user, { organizationId, name });
}

async function newTeam(user: User, organizationId: string, name = "Support") {
  const response = await createTeam(user, organizationId, name);
  expect(response.status).toBe(200);
  return ((await response.json()) as { id: string }).id;
}

function renameTeam(
  user: User | null,
  organizationId: string,
  teamId: string,
  name: unknown,
) {
  return post("/organization/update-team", user, {
    teamId,
    data: { name, organizationId },
  });
}

function removeTeam(user: User | null, organizationId: string, teamId: string) {
  return post("/organization/remove-team", user, { teamId, organizationId });
}

function addTeamMember(
  user: User | null,
  organizationId: string,
  teamId: string,
  target: User,
) {
  return post("/organization/add-team-member", user, {
    teamId,
    userId: target.userId,
    organizationId,
  });
}

function removeTeamMember(
  user: User | null,
  organizationId: string,
  teamId: string,
  target: User,
) {
  return post("/organization/remove-team-member", user, {
    teamId,
    userId: target.userId,
    organizationId,
  });
}

async function teamsOf(organizationId: string) {
  return db
    .select({ id: teamTable.id, name: teamTable.name })
    .from(teamTable)
    .where(eq(teamTable.organizationId, organizationId));
}

async function teamMemberIds(teamId: string) {
  const rows = await db
    .select({ userId: teamMemberTable.userId })
    .from(teamMemberTable)
    .where(eq(teamMemberTable.teamId, teamId));
  return rows.map((row) => row.userId).sort();
}

async function memberCount(organizationId: string) {
  const rows = await db
    .select({ id: memberTable.id })
    .from(memberTable)
    .where(eq(memberTable.organizationId, organizationId));
  return rows.length;
}

describe("teams", () => {
  it("does not create a default team with a new organization", async () => {
    const owner = await signIn("Nia");
    const organizationId = await createOrganization(owner, "Fresh");
    expect(await teamsOf(organizationId)).toEqual([]);
  });

  it.each(["owner", "admin"] as const)(
    "lets an %s create, rename and delete a team",
    async (who) => {
      const org = await organizationWithPeople();

      const created = await createTeam(
        org[who],
        org.organizationId,
        "  Support  ",
      );
      expect(created.status).toBe(200);
      const { id } = (await created.json()) as { id: string };
      expect(await teamsOf(org.organizationId)).toEqual([
        { id, name: "Support" },
      ]);

      const renamed = await renameTeam(
        org[who],
        org.organizationId,
        id,
        " Customer Care ",
      );
      expect(renamed.status).toBe(200);
      expect(await teamsOf(org.organizationId)).toEqual([
        { id, name: "Customer Care" },
      ]);

      expect((await removeTeam(org[who], org.organizationId, id)).status).toBe(
        200,
      );
      expect(await teamsOf(org.organizationId)).toEqual([]);
    },
  );

  it("refuses a member creating, renaming or deleting a team, and changes nothing", async () => {
    const org = await organizationWithPeople();
    const teamId = await newTeam(org.owner, org.organizationId);

    const created = await createTeam(org.member, org.organizationId, "Mine");
    expect(created.status).toBe(403);

    const renamed = await renameTeam(
      org.member,
      org.organizationId,
      teamId,
      "Renamed",
    );
    expect(renamed.status).toBe(403);

    const removed = await removeTeam(org.member, org.organizationId, teamId);
    expect(removed.status).toBe(403);

    expect(await teamsOf(org.organizationId)).toEqual([
      { id: teamId, name: "Support" },
    ]);
  });

  // Better Auth's own body schema refuses a non-string, and an empty
  // string on rename (`VALIDATION_ERROR`); the app's hook refuses the rest.
  it.each([
    ["an empty name", "", /^(INVALID_TEAM_NAME|VALIDATION_ERROR)$/],
    ["only spaces", "   ", new RegExp(`^${INVALID_TEAM_NAME}$`)],
    [
      "a name that is too long",
      "x".repeat(TEAM_NAME_MAX_LENGTH + 1),
      new RegExp(`^${INVALID_TEAM_NAME}$`),
    ],
    ["a name that is not a string", 42, /^VALIDATION_ERROR$/],
  ])("refuses %s on create and on rename", async (_label, name, code) => {
    const org = await organizationWithPeople();
    const teamId = await newTeam(org.owner, org.organizationId);

    const created = await createTeam(org.owner, org.organizationId, name);
    expect(created.status).toBe(400);
    expect(await created.json()).toMatchObject({
      code: expect.stringMatching(code),
    });

    const renamed = await renameTeam(
      org.owner,
      org.organizationId,
      teamId,
      name,
    );
    expect(renamed.status).toBe(400);
    expect(await renamed.json()).toMatchObject({
      code: expect.stringMatching(code),
    });

    expect(await teamsOf(org.organizationId)).toEqual([
      { id: teamId, name: "Support" },
    ]);
  });

  it("accepts a name of exactly the maximum length", async () => {
    const org = await organizationWithPeople();
    const name = "x".repeat(TEAM_NAME_MAX_LENGTH);
    const response = await createTeam(org.owner, org.organizationId, name);
    expect(response.status).toBe(200);
  });

  it.each(["owner", "admin"] as const)(
    "lets an %s add and remove team members",
    async (who) => {
      const org = await organizationWithPeople();
      const teamId = await newTeam(org.owner, org.organizationId);

      expect(
        (await addTeamMember(org[who], org.organizationId, teamId, org.member))
          .status,
      ).toBe(200);
      expect(
        (await addTeamMember(org[who], org.organizationId, teamId, org.other))
          .status,
      ).toBe(200);
      expect(await teamMemberIds(teamId)).toEqual(
        [org.member.userId, org.other.userId].sort(),
      );

      expect(
        (
          await removeTeamMember(
            org[who],
            org.organizationId,
            teamId,
            org.member,
          )
        ).status,
      ).toBe(200);
      expect(await teamMemberIds(teamId)).toEqual([org.other.userId]);
    },
  );

  it("refuses a member adding or removing team members, and changes nothing", async () => {
    const org = await organizationWithPeople();
    const teamId = await newTeam(org.owner, org.organizationId);
    await addTeamMember(org.owner, org.organizationId, teamId, org.member);

    const added = await addTeamMember(
      org.member,
      org.organizationId,
      teamId,
      org.other,
    );
    expect(added.status).toBe(403);

    const removed = await removeTeamMember(
      org.member,
      org.organizationId,
      teamId,
      org.member,
    );
    expect(removed.status).toBe(403);

    expect(await teamMemberIds(teamId)).toEqual([org.member.userId]);
  });

  it("refuses to add a user who is not a member of the organization", async () => {
    const org = await organizationWithPeople();
    const teamId = await newTeam(org.owner, org.organizationId);
    const outsider = await signIn("Uma");
    // A member of another organization, not this one.
    const elsewhere = await createOrganization(outsider, "Elsewhere");
    expect(elsewhere).toBeTruthy();

    const response = await addTeamMember(
      org.owner,
      org.organizationId,
      teamId,
      outsider,
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION",
    });
    expect(await teamMemberIds(teamId)).toEqual([]);
  });

  it("refuses to touch a team of another organization", async () => {
    const org = await organizationWithPeople();
    const theirs = await organizationWithPeople();
    const theirTeam = await newTeam(theirs.owner, theirs.organizationId);

    // The owner of one organization names their own organization but the
    // other organization's team.
    const renamed = await renameTeam(
      org.owner,
      org.organizationId,
      theirTeam,
      "Taken over",
    );
    expect(renamed.status).toBe(400);
    const removed = await removeTeam(org.owner, org.organizationId, theirTeam);
    expect(removed.status).toBe(400);
    const added = await addTeamMember(
      org.owner,
      org.organizationId,
      theirTeam,
      org.member,
    );
    expect(added.status).toBe(400);
    // Naming the other organization does not help: they are not in it.
    const direct = await createTeam(org.owner, theirs.organizationId, "Sneaky");
    expect(direct.status).toBe(403);

    expect(await teamsOf(theirs.organizationId)).toEqual([
      { id: theirTeam, name: "Support" },
    ]);
    expect(await teamMemberIds(theirTeam)).toEqual([]);
  });

  it("keeps the organization's members when a team is deleted", async () => {
    const org = await organizationWithPeople();
    const teamId = await newTeam(org.owner, org.organizationId);
    await addTeamMember(org.owner, org.organizationId, teamId, org.member);
    await addTeamMember(org.owner, org.organizationId, teamId, org.other);
    expect(await memberCount(org.organizationId)).toBe(4);

    expect(
      (await removeTeam(org.admin, org.organizationId, teamId)).status,
    ).toBe(200);

    expect(await teamMemberIds(teamId)).toEqual([]);
    expect(await memberCount(org.organizationId)).toBe(4);
  });

  it("removes someone from its teams when they leave the organization", async () => {
    const org = await organizationWithPeople();
    const teamId = await newTeam(org.owner, org.organizationId);
    await addTeamMember(org.owner, org.organizationId, teamId, org.member);
    await addTeamMember(org.owner, org.organizationId, teamId, org.other);

    const left = await post("/organization/leave", org.member, {
      organizationId: org.organizationId,
    });
    expect(left.status).toBe(200);

    expect(await teamMemberIds(teamId)).toEqual([org.other.userId]);
  });

  it("removes the teams and their memberships with the organization", async () => {
    const org = await organizationWithPeople();
    const teamId = await newTeam(org.owner, org.organizationId);
    await addTeamMember(org.owner, org.organizationId, teamId, org.member);

    const deleted = await post("/organization/delete", org.owner, {
      organizationId: org.organizationId,
    });
    expect(deleted.status).toBe(200);

    expect(await teamsOf(org.organizationId)).toEqual([]);
    expect(await teamMemberIds(teamId)).toEqual([]);
  });

  it("refuses signed-out requests", async () => {
    const org = await organizationWithPeople();
    const teamId = await newTeam(org.owner, org.organizationId);

    expect((await createTeam(null, org.organizationId, "Nope")).status).toBe(
      401,
    );
    expect(
      (await renameTeam(null, org.organizationId, teamId, "Nope")).status,
    ).toBe(401);
    expect((await removeTeam(null, org.organizationId, teamId)).status).toBe(
      401,
    );
    expect(
      (await addTeamMember(null, org.organizationId, teamId, org.member))
        .status,
    ).toBe(401);
    expect(await teamsOf(org.organizationId)).toEqual([
      { id: teamId, name: "Support" },
    ]);
  });
});
