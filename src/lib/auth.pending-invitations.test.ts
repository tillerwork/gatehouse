import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  invitation as invitationTable,
  member as memberTable,
} from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";
import { authHttp } from "./auth-http-test-utils";
import { toPendingInvitationRows } from "./pending-invitations";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves the pending invitations list and its Cancel button through real
 * HTTP requests to the auth handler on a PGlite database: owners and admins
 * list and cancel the organization's invitations, a cancelled invitation
 * cannot be accepted, members are refused both (403) with nothing changed,
 * and nobody can cancel another organization's invitation.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv(
  "BETTER_AUTH_SECRET",
  "pending-invitations-test-secret-".padEnd(48, "x"),
);
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");
const { createTestSession } = await import("./auth-test-utils");

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
const mailer = createMemoryMailer();
const http = authHttp(() => auth, BASE_URL);

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db, { mailer });
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

let counter = 0;
function uniqueEmail(base = "user") {
  counter += 1;
  return `${base}-${counter}@example.test`;
}

/** A signed-in, verified user: their id, email and session cookie. */
async function signIn(name = "Test User", email = uniqueEmail()) {
  const login = await createTestSession(db, {
    email,
    name,
    emailVerified: true,
  });
  return {
    userId: login.user.id,
    email,
    cookie: login.headers.get("cookie") ?? "",
  };
}

type User = Awaited<ReturnType<typeof signIn>>;

/** An organization owned by a new user. */
async function createOrganization(name = "Acme Labs") {
  const owner = await signIn("Olive Owner");
  counter += 1;
  const response = await http.post(
    "/organization/create",
    { name, slug: `org-${counter}` },
    { cookie: owner.cookie },
  );
  expect(response.status).toBe(200);
  const org = (await response.json()) as { id: string };
  return { owner, orgId: org.id };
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

async function invite(
  inviter: User,
  organizationId: string,
  email: string,
  role = "member",
) {
  const response = await http.post(
    "/organization/invite-member",
    { email, role, organizationId },
    { cookie: inviter.cookie },
  );
  expect(response.status).toBe(200);
  return (await response.json()) as { id: string };
}

function list(user: User | undefined, organizationId: string) {
  return http.get(
    `/organization/list-invitations?organizationId=${encodeURIComponent(organizationId)}`,
    { cookie: user?.cookie },
  );
}

function cancel(user: User | undefined, invitationId: string) {
  return http.post(
    "/organization/cancel-invitation",
    { invitationId },
    { cookie: user?.cookie },
  );
}

async function statusOf(invitationId: string) {
  const [row] = await db
    .select({ status: invitationTable.status })
    .from(invitationTable)
    .where(eq(invitationTable.id, invitationId));
  return row?.status ?? null;
}

type ListedInvitation = {
  id: string;
  email: string;
  role: string;
  status: string;
  inviterId: string;
  expiresAt: string;
  createdAt: string;
};

async function listOk(user: User, organizationId: string) {
  const response = await list(user, organizationId);
  expect(response.status).toBe(200);
  return (await response.json()) as ListedInvitation[];
}

describe("listing invitations", () => {
  it("an owner sees the organization's invitations with email, role, inviter and expiry", async () => {
    const { owner, orgId } = await createOrganization();
    const first = await invite(owner, orgId, uniqueEmail("ann"), "admin");
    const second = await invite(owner, orgId, uniqueEmail("bob"));

    const listed = await listOk(owner, orgId);

    expect(listed.map((row) => row.id).sort()).toEqual(
      [first.id, second.id].sort(),
    );
    const rows = toPendingInvitationRows(
      listed.map((row) => ({
        ...row,
        expiresAt: new Date(row.expiresAt),
        createdAt: new Date(row.createdAt),
      })),
      {
        inviters: new Map([
          [owner.userId, { name: "Olive Owner", email: owner.email }],
        ]),
      },
    );
    expect(rows).toHaveLength(2);
    const admin = rows.find((row) => row.id === first.id);
    expect(admin).toMatchObject({
      role: "Admin",
      invitedBy: `Olive Owner (${owner.email})`,
      expired: false,
    });
  });

  it("an admin sees them too, but not invitations for the owner role", async () => {
    const { owner, orgId } = await createOrganization();
    const admin = await signIn("Ada Admin");
    await addMember(orgId, admin, "admin");
    const forMember = await invite(admin, orgId, uniqueEmail("carl"));
    const forOwner = await invite(owner, orgId, uniqueEmail("dee"), "owner");

    const listed = await listOk(admin, orgId);

    expect(listed.map((row) => row.id)).toEqual([forMember.id]);
    expect((await listOk(owner, orgId)).map((row) => row.id).sort()).toEqual(
      [forMember.id, forOwner.id].sort(),
    );
  });

  it("a member gets 403 and no invitations", async () => {
    const { owner, orgId } = await createOrganization();
    const member = await signIn("Max Member");
    await addMember(orgId, member, "member");
    await invite(owner, orgId, uniqueEmail("eve"));

    const response = await list(member, orgId);

    expect(response.status).toBe(403);
    expect(JSON.stringify(await response.json())).not.toContain("eve-");
  });

  it("someone outside the organization gets 403", async () => {
    const { owner, orgId } = await createOrganization();
    await invite(owner, orgId, uniqueEmail("fay"));
    const outsider = await signIn("Oscar Outsider");

    expect((await list(outsider, orgId)).status).toBe(403);
  });

  it("a signed-out request gets 401", async () => {
    const { orgId } = await createOrganization();

    expect((await list(undefined, orgId)).status).toBe(401);
  });
});

describe("cancelling an invitation", () => {
  it("an owner can, and the invitation leaves the pending list", async () => {
    const { owner, orgId } = await createOrganization();
    const invitation = await invite(owner, orgId, uniqueEmail("gus"));

    const response = await cancel(owner, invitation.id);

    expect(response.status).toBe(200);
    expect(await statusOf(invitation.id)).toBe("canceled");
    const listed = await listOk(owner, orgId);
    const rows = toPendingInvitationRows(
      listed.map((row) => ({
        ...row,
        expiresAt: new Date(row.expiresAt),
        createdAt: new Date(row.createdAt),
      })),
      { inviters: new Map() },
    );
    expect(rows.map((row) => row.id)).not.toContain(invitation.id);
  });

  it("an admin can", async () => {
    const { owner, orgId } = await createOrganization();
    const admin = await signIn("Ada Admin");
    await addMember(orgId, admin, "admin");
    const invitation = await invite(owner, orgId, uniqueEmail("hal"));

    expect((await cancel(admin, invitation.id)).status).toBe(200);
    expect(await statusOf(invitation.id)).toBe("canceled");
  });

  it("a cancelled invitation can no longer be accepted", async () => {
    const { owner, orgId } = await createOrganization();
    const invitee = await signIn("Ivy Invitee");
    const invitation = await invite(owner, orgId, invitee.email);
    expect((await cancel(owner, invitation.id)).status).toBe(200);

    const response = await http.post(
      "/organization/accept-invitation",
      { invitationId: invitation.id },
      { cookie: invitee.cookie },
    );

    expect(response.status).toBe(400);
    const memberships = await db
      .select()
      .from(memberTable)
      .where(eq(memberTable.userId, invitee.userId));
    expect(memberships).toEqual([]);
    expect(await statusOf(invitation.id)).toBe("canceled");
  });

  it("a member gets 403 and the invitation stays pending", async () => {
    const { owner, orgId } = await createOrganization();
    const member = await signIn("Max Member");
    await addMember(orgId, member, "member");
    const invitation = await invite(owner, orgId, uniqueEmail("jo"));

    const response = await cancel(member, invitation.id);

    expect(response.status).toBe(403);
    expect(((await response.json()) as { code?: string }).code).toBe(
      "YOU_ARE_NOT_ALLOWED_TO_CANCEL_THIS_INVITATION",
    );
    expect(await statusOf(invitation.id)).toBe("pending");
  });

  it("the owner of another organization cannot cancel it", async () => {
    const { owner, orgId } = await createOrganization("Acme Labs");
    const other = await createOrganization("Globex");
    const invitation = await invite(owner, orgId, uniqueEmail("kim"));

    const response = await cancel(other.owner, invitation.id);

    expect(response.status).toBe(400);
    expect(((await response.json()) as { code?: string }).code).toBe(
      "MEMBER_NOT_FOUND",
    );
    expect(await statusOf(invitation.id)).toBe("pending");
  });

  it("an admin elsewhere who is only a member here gets 403", async () => {
    const { owner, orgId } = await createOrganization("Acme Labs");
    const other = await createOrganization("Globex");
    const admin = await signIn("Ada Admin");
    await addMember(other.orgId, admin, "admin");
    await addMember(orgId, admin, "member");
    const invitation = await invite(owner, orgId, uniqueEmail("lou"));

    expect((await cancel(admin, invitation.id)).status).toBe(403);
    expect(await statusOf(invitation.id)).toBe("pending");
  });

  it("a signed-out request gets 401 and changes nothing", async () => {
    const { owner, orgId } = await createOrganization();
    const invitation = await invite(owner, orgId, uniqueEmail("mo"));

    expect((await cancel(undefined, invitation.id)).status).toBe(401);
    expect(await statusOf(invitation.id)).toBe("pending");
  });

  it("a request from an untrusted origin gets 403 and changes nothing", async () => {
    const { owner, orgId } = await createOrganization();
    const invitation = await invite(owner, orgId, uniqueEmail("ned"));

    const response = await http.post(
      "/organization/cancel-invitation",
      { invitationId: invitation.id },
      { cookie: owner.cookie, headers: { origin: "https://evil.example" } },
    );

    expect(response.status).toBe(403);
    expect(await statusOf(invitation.id)).toBe("pending");
  });

  it("a made-up invitation id is refused", async () => {
    const { owner } = await createOrganization();

    const response = await cancel(owner, "no-such-invitation");

    expect(response.status).toBe(400);
    expect(((await response.json()) as { code?: string }).code).toBe(
      "INVITATION_NOT_FOUND",
    );
  });
});
