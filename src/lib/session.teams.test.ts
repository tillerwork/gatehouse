import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  member as memberTable,
  organization as organizationTable,
  session as sessionTable,
  team as teamTable,
  teamMember as teamMemberTable,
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
vi.stubEnv("BETTER_AUTH_SECRET", "session-teams-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { getActiveOrganizationTeams } = await import("./session");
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

/** A user who is `role` in `organizationId`, with it active on the session. */
async function join(organizationId: string, role: string, name: string) {
  const login = await createTestSession(database(), {
    name,
    email: `${name.toLowerCase()}-${crypto.randomUUID()}@example.test`,
  });
  await database().insert(memberTable).values({
    id: crypto.randomUUID(),
    organizationId,
    userId: login.user.id,
    role,
    createdAt: new Date(),
  });
  await database()
    .update(sessionTable)
    .set({ activeOrganizationId: organizationId })
    .where(eq(sessionTable.id, login.session.id));
  return login;
}

async function createTeam(
  organizationId: string,
  name: string,
  userIds: string[],
  createdAt: Date,
) {
  const id = crypto.randomUUID();
  await database().insert(teamTable).values({
    id,
    name,
    organizationId,
    createdAt,
  });
  for (const userId of userIds) {
    await database().insert(teamMemberTable).values({
      id: crypto.randomUUID(),
      teamId: id,
      userId,
      createdAt: new Date(),
    });
  }
  return id;
}

beforeEach(() => {
  requestHeaders.current = new Headers();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe("getActiveOrganizationTeams", () => {
  it("is empty when nobody is signed in", async () => {
    expect(await getActiveOrganizationTeams()).toEqual([]);
  });

  it("gives owners and admins every team with its members, oldest first", async () => {
    const organizationId = await createOrganization();
    const owner = await join(organizationId, "owner", "Olive");
    const admin = await join(organizationId, "admin", "Adam");
    const member = await join(organizationId, "member", "Mia");
    const support = await createTeam(
      organizationId,
      "Support",
      [member.user.id],
      new Date("2026-02-01"),
    );
    const engineering = await createTeam(
      organizationId,
      "Engineering",
      [owner.user.id, member.user.id],
      new Date("2026-01-01"),
    );
    const empty = await createTeam(
      organizationId,
      "Empty",
      [],
      new Date("2026-03-01"),
    );

    for (const viewer of [owner, admin]) {
      requestHeaders.current = viewer.headers;
      const teams = await getActiveOrganizationTeams();
      expect(teams.map((team) => [team.id, team.name])).toEqual([
        [engineering, "Engineering"],
        [support, "Support"],
        [empty, "Empty"],
      ]);
      expect(
        teams.map((team) => team.members.map((row) => row.name).sort()),
      ).toEqual([["Mia", "Olive"], ["Mia"], []]);
      expect(Object.keys(teams[0].members[0]).sort()).toEqual([
        "email",
        "name",
        "userId",
      ]);
    }
  });

  it("gives members only the teams they are in, with who else is in them", async () => {
    const organizationId = await createOrganization();
    const owner = await join(organizationId, "owner", "Olive");
    const member = await join(organizationId, "member", "Mia");
    const other = await join(organizationId, "member", "Omar");
    await createTeam(
      organizationId,
      "Support",
      [member.user.id, other.user.id],
      new Date("2026-01-01"),
    );
    await createTeam(
      organizationId,
      "Leadership",
      [owner.user.id],
      new Date("2026-01-02"),
    );

    requestHeaders.current = member.headers;
    const teams = await getActiveOrganizationTeams();

    expect(teams.map((team) => team.name)).toEqual(["Support"]);
    expect(teams[0].members.map((row) => row.name).sort()).toEqual([
      "Mia",
      "Omar",
    ]);
  });

  it("is empty for a member in no team", async () => {
    const organizationId = await createOrganization();
    await join(organizationId, "owner", "Olive");
    const member = await join(organizationId, "member", "Mia");
    await createTeam(organizationId, "Support", [], new Date());

    requestHeaders.current = member.headers;
    expect(await getActiveOrganizationTeams()).toEqual([]);
  });

  it("never shows another organization's teams", async () => {
    const mine = await createOrganization();
    const theirs = await createOrganization();
    const owner = await join(mine, "owner", "Olive");
    const stranger = await join(theirs, "owner", "Sam");
    await createTeam(theirs, "Theirs", [stranger.user.id], new Date());
    await createTeam(mine, "Mine", [owner.user.id], new Date());

    requestHeaders.current = owner.headers;
    expect((await getActiveOrganizationTeams()).map((t) => t.name)).toEqual([
      "Mine",
    ]);
  });

  it("is empty when the active organization is one the user is not in", async () => {
    const mine = await createOrganization();
    const theirs = await createOrganization();
    const owner = await join(mine, "owner", "Olive");
    await join(theirs, "owner", "Sam");
    await createTeam(theirs, "Theirs", [], new Date());
    await database()
      .update(sessionTable)
      .set({ activeOrganizationId: theirs })
      .where(eq(sessionTable.id, owner.session.id));

    requestHeaders.current = owner.headers;
    expect(await getActiveOrganizationTeams()).toEqual([]);
  });
});
