import { and, eq } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  invitation as invitationTable,
  member as memberTable,
  session as sessionTable,
} from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { INVITATION_TTL_SECONDS, invitationURL } from "@/lib/invitations";
import { createMemoryMailer } from "@/lib/mail/memory";
import { nextTestClientIp } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves the invitation flow through real HTTP requests to the auth handler
 * on a PGlite database, with the memory mailer catching the emails: only
 * owners and admins can invite, the email links to `/invitations/<id>`,
 * accepting adds a membership with the invited role, and expired, declined,
 * used or someone else's invitations are refused.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "invitations-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");
const { createTestSession } = await import("./auth-test-utils");

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
const mailer = createMemoryMailer();

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db, { mailer });
});

beforeEach(() => {
  mailer.clear();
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

/** A signed-in user: their ids, email and the cookie a browser would send. */
async function signIn({
  email = uniqueEmail(),
  name = "Test User",
  emailVerified = true,
}: { email?: string; name?: string; emailVerified?: boolean } = {}) {
  const login = await createTestSession(db, { email, name, emailVerified });
  return {
    userId: login.user.id,
    sessionId: login.session.id,
    email,
    cookie: login.headers.get("cookie") ?? "",
  };
}

type User = Awaited<ReturnType<typeof signIn>>;

/** Sends a request from the app's own origin, as the browser client does. */
async function request(
  method: "GET" | "POST",
  path: string,
  {
    user,
    body,
    origin = BASE_URL,
  }: { user?: User; body?: unknown; origin?: string } = {},
) {
  return auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      method,
      headers: {
        origin,
        "x-forwarded-for": nextTestClientIp(),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(user ? { cookie: user.cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

/** An organization owned by a new user. */
async function createOrganization(name = "Acme Labs") {
  const owner = await signIn({ name: "Olive Owner" });
  counter += 1;
  const response = await request("POST", "/organization/create", {
    user: owner,
    body: { name, slug: `org-${counter}` },
  });
  expect(response.status).toBe(200);
  const org = (await response.json()) as { id: string; name: string };
  return { owner, org };
}

/** Adds `user` to the organization directly, with `role`. */
async function addMember(organizationId: string, user: User, role: string) {
  await db.insert(memberTable).values({
    id: crypto.randomUUID(),
    organizationId,
    userId: user.userId,
    role,
    createdAt: new Date(),
  });
}

function invite(
  inviter: User,
  organizationId: string,
  email: string,
  role = "member",
) {
  return request("POST", "/organization/invite-member", {
    user: inviter,
    body: { email, role, organizationId },
  });
}

async function inviteOk(
  inviter: User,
  organizationId: string,
  email: string,
  role = "member",
) {
  const response = await invite(inviter, organizationId, email, role);
  expect(response.status).toBe(200);
  return (await response.json()) as {
    id: string;
    role: string;
    status: string;
    expiresAt: string;
  };
}

async function invitationsFor(organizationId: string) {
  return db
    .select()
    .from(invitationTable)
    .where(eq(invitationTable.organizationId, organizationId));
}

async function membershipOf(organizationId: string, userId: string) {
  const [row] = await db
    .select()
    .from(memberTable)
    .where(
      and(
        eq(memberTable.organizationId, organizationId),
        eq(memberTable.userId, userId),
      ),
    );
  return row ?? null;
}

function accept(user: User | undefined, invitationId: string) {
  return request("POST", "/organization/accept-invitation", {
    user,
    body: { invitationId },
  });
}

function decline(user: User | undefined, invitationId: string) {
  return request("POST", "/organization/reject-invitation", {
    user,
    body: { invitationId },
  });
}

describe("who can invite", () => {
  it("an owner can, with a role, and the invitation expires in 48 hours", async () => {
    const { owner, org } = await createOrganization();
    const email = uniqueEmail("invitee");
    const before = Date.now();

    const invitation = await inviteOk(owner, org.id, email, "admin");

    expect(invitation).toMatchObject({ role: "admin", status: "pending" });
    const expiresAt = new Date(invitation.expiresAt).getTime();
    expect(expiresAt - before).toBeGreaterThanOrEqual(
      INVITATION_TTL_SECONDS * 1000 - 5_000,
    );
    expect(expiresAt - before).toBeLessThanOrEqual(
      INVITATION_TTL_SECONDS * 1000 + 5_000,
    );
    expect(INVITATION_TTL_SECONDS).toBe(48 * 60 * 60);
  });

  it("an admin can", async () => {
    const { org } = await createOrganization();
    const admin = await signIn();
    await addMember(org.id, admin, "admin");

    await inviteOk(admin, org.id, uniqueEmail("invitee"));
  });

  it("a member cannot: 403, nothing saved and no email sent", async () => {
    const { org } = await createOrganization();
    const plain = await signIn();
    await addMember(org.id, plain, "member");
    const email = uniqueEmail("invitee");

    const response = await invite(plain, org.id, email);

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION",
    });
    expect(await invitationsFor(org.id)).toHaveLength(0);
    expect(mailer.latest(email)).toBeUndefined();
  });

  it("someone outside the organization cannot", async () => {
    const { org } = await createOrganization();
    const outsider = await signIn();
    const email = uniqueEmail("invitee");

    const response = await invite(outsider, org.id, email);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "MEMBER_NOT_FOUND" });
    expect(await invitationsFor(org.id)).toHaveLength(0);
    expect(mailer.latest(email)).toBeUndefined();
  });

  it("an admin cannot invite an owner, but an owner can", async () => {
    const { owner, org } = await createOrganization();
    const admin = await signIn();
    await addMember(org.id, admin, "admin");

    const response = await invite(admin, org.id, uniqueEmail(), "owner");

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE",
    });
    await inviteOk(owner, org.id, uniqueEmail(), "owner");
  });

  it("an unknown role is refused", async () => {
    const { owner, org } = await createOrganization();

    const response = await invite(owner, org.id, uniqueEmail(), "superuser");

    expect(response.status).toBe(400);
    expect(await invitationsFor(org.id)).toHaveLength(0);
  });

  it("a signed-out request gets 401", async () => {
    const { org } = await createOrganization();

    const response = await request("POST", "/organization/invite-member", {
      body: { email: uniqueEmail(), role: "member", organizationId: org.id },
    });

    expect(response.status).toBe(401);
    expect(await invitationsFor(org.id)).toHaveLength(0);
  });

  it("a request from an untrusted origin gets 403", async () => {
    const { owner, org } = await createOrganization();

    const response = await request("POST", "/organization/invite-member", {
      user: owner,
      origin: "https://evil.example",
      body: { email: uniqueEmail(), role: "member", organizationId: org.id },
    });

    expect(response.status).toBe(403);
    expect(await invitationsFor(org.id)).toHaveLength(0);
  });
});

describe("the invitation email", () => {
  it("goes through the mailer with a link to /invitations/<id>", async () => {
    const { owner, org } = await createOrganization("Acme Labs");
    const email = uniqueEmail("invitee");

    const invitation = await inviteOk(owner, org.id, email, "admin");

    const message = mailer.latest(email);
    expect(message).toBeDefined();
    const url = invitationURL(BASE_URL, invitation.id);
    expect(url).toBe(`${BASE_URL}/invitations/${invitation.id}`);
    expect(message?.subject).toBe("Join Acme Labs on Gatehouse");
    expect(message?.text).toContain(url);
    expect(message?.text).toContain("as Admin");
    expect(message?.text).toContain(owner.email);
    expect(message?.html).toContain(`href="${url}"`);
  });

  it("escapes the organization name in the HTML", async () => {
    const { owner, org } = await createOrganization("<b>Evil</b> & Co");
    const email = uniqueEmail("invitee");

    await inviteOk(owner, org.id, email);

    const html = mailer.latest(email)?.html ?? "";
    expect(html).not.toContain("<b>Evil</b>");
    expect(html).toContain("&lt;b&gt;Evil&lt;/b&gt; &amp; Co");
  });
});

describe("accepting", () => {
  it("adds a membership with the invited role and makes it active", async () => {
    const { owner, org } = await createOrganization();
    const invitee = await signIn();
    const invitation = await inviteOk(owner, org.id, invitee.email, "admin");

    const response = await accept(invitee, invitation.id);

    expect(response.status).toBe(200);
    const membership = await membershipOf(org.id, invitee.userId);
    expect(membership?.role).toBe("admin");
    const [saved] = await db
      .select()
      .from(invitationTable)
      .where(eq(invitationTable.id, invitation.id));
    expect(saved.status).toBe("accepted");
    const [session] = await db
      .select({ activeOrganizationId: sessionTable.activeOrganizationId })
      .from(sessionTable)
      .where(eq(sessionTable.id, invitee.sessionId));
    expect(session.activeOrganizationId).toBe(org.id);
  });

  it("gives the member role when invited as a member", async () => {
    const { owner, org } = await createOrganization();
    const invitee = await signIn();
    const invitation = await inviteOk(owner, org.id, invitee.email, "member");

    expect((await accept(invitee, invitation.id)).status).toBe(200);

    expect((await membershipOf(org.id, invitee.userId))?.role).toBe("member");
  });

  it("matches the email regardless of case", async () => {
    const { owner, org } = await createOrganization();
    const invitee = await signIn();
    const invitation = await inviteOk(
      owner,
      org.id,
      invitee.email.toUpperCase(),
    );

    expect((await accept(invitee, invitation.id)).status).toBe(200);
    expect(await membershipOf(org.id, invitee.userId)).not.toBeNull();
  });

  it("refuses an expired invitation", async () => {
    const { owner, org } = await createOrganization();
    const invitee = await signIn();
    const invitation = await inviteOk(owner, org.id, invitee.email);
    await db
      .update(invitationTable)
      .set({ expiresAt: new Date(Date.now() - 1_000) })
      .where(eq(invitationTable.id, invitation.id));

    const response = await accept(invitee, invitation.id);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "INVITATION_NOT_FOUND",
    });
    expect(await membershipOf(org.id, invitee.userId)).toBeNull();
  });

  it("only works for the invited email: anyone else gets 403", async () => {
    const { owner, org } = await createOrganization();
    const invitedEmail = uniqueEmail("invitee");
    const someoneElse = await signIn();
    const invitation = await inviteOk(owner, org.id, invitedEmail);

    const response = await accept(someoneElse, invitation.id);

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION",
    });
    expect(await membershipOf(org.id, someoneElse.userId)).toBeNull();
    const [saved] = await db
      .select()
      .from(invitationTable)
      .where(eq(invitationTable.id, invitation.id));
    expect(saved.status).toBe("pending");
  });

  it("needs the invited email to be verified", async () => {
    const { owner, org } = await createOrganization();
    const unverified = await signIn({ emailVerified: false });
    const invitation = await inviteOk(owner, org.id, unverified.email);

    const response = await accept(unverified, invitation.id);

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "EMAIL_VERIFICATION_REQUIRED_BEFORE_ACCEPTING_OR_REJECTING_INVITATION",
    });
    expect(await membershipOf(org.id, unverified.userId)).toBeNull();
  });

  it("works once: a second accept is refused", async () => {
    const { owner, org } = await createOrganization();
    const invitee = await signIn();
    const invitation = await inviteOk(owner, org.id, invitee.email);
    expect((await accept(invitee, invitation.id)).status).toBe(200);

    const again = await accept(invitee, invitation.id);

    expect(again.status).toBe(400);
    const members = await db
      .select()
      .from(memberTable)
      .where(eq(memberTable.userId, invitee.userId));
    expect(members).toHaveLength(1);
  });

  it("answers 401 to a signed-out request", async () => {
    const { owner, org } = await createOrganization();
    const invitation = await inviteOk(owner, org.id, uniqueEmail());

    expect((await accept(undefined, invitation.id)).status).toBe(401);
  });

  it("refuses a made-up invitation id", async () => {
    const invitee = await signIn();

    const response = await accept(invitee, "not-a-real-invitation");

    expect(response.status).toBe(400);
  });
});

describe("declining", () => {
  it("marks the invitation declined, adds no membership, and it cannot be accepted after", async () => {
    const { owner, org } = await createOrganization();
    const invitee = await signIn();
    const invitation = await inviteOk(owner, org.id, invitee.email);

    const response = await decline(invitee, invitation.id);

    expect(response.status).toBe(200);
    const [saved] = await db
      .select()
      .from(invitationTable)
      .where(eq(invitationTable.id, invitation.id));
    expect(saved.status).toBe("rejected");
    expect(await membershipOf(org.id, invitee.userId)).toBeNull();
    expect((await accept(invitee, invitation.id)).status).toBe(400);
    expect(await membershipOf(org.id, invitee.userId)).toBeNull();
  });

  it("only works for the invited email", async () => {
    const { owner, org } = await createOrganization();
    const someoneElse = await signIn();
    const invitation = await inviteOk(owner, org.id, uniqueEmail());

    const response = await decline(someoneElse, invitation.id);

    expect(response.status).toBe(403);
    const [saved] = await db
      .select()
      .from(invitationTable)
      .where(eq(invitationTable.id, invitation.id));
    expect(saved.status).toBe("pending");
  });
});

describe("viewing an invitation", () => {
  it("shows the recipient the organization, role and inviter", async () => {
    const { owner, org } = await createOrganization("Acme Labs");
    const invitee = await signIn();
    const invitation = await inviteOk(owner, org.id, invitee.email, "admin");

    const response = await request(
      "GET",
      `/organization/get-invitation?id=${encodeURIComponent(invitation.id)}`,
      { user: invitee },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id: invitation.id,
      organizationName: "Acme Labs",
      role: "admin",
      inviterEmail: owner.email,
    });
  });

  it("tells anyone else nothing about it", async () => {
    const { owner, org } = await createOrganization("Acme Labs");
    const someoneElse = await signIn();
    const invitation = await inviteOk(owner, org.id, uniqueEmail());

    const response = await request(
      "GET",
      `/organization/get-invitation?id=${encodeURIComponent(invitation.id)}`,
      { user: someoneElse },
    );

    expect(response.status).toBe(403);
    const text = await response.text();
    expect(text).not.toContain("Acme Labs");
  });
});
