import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  member as memberTable,
  organization as organizationTable,
} from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import {
  NOT_A_MEMBER,
  NOT_ALLOWED_TO_UPDATE,
} from "@/lib/organization-details";
import { INVALID_ORGANIZATION } from "@/lib/organizations";
import { nextTestClientIp } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves renaming an organization and changing its slug through real HTTP
 * requests to Better Auth's `/organization/update` on a PGlite database:
 * owners and admins can, members get 403 and nothing changes, a slug
 * another organization has is refused and both stay as they were, the
 * name and slug rules hold on the server, and outsiders and signed-out
 * requests are refused.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "org-details-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");
const { createTestSession } = await import("./auth-test-utils");

let db: TestDb;
let auth: ReturnType<typeof createAuth>;

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db);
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
  const slug = `org-${counter}`;
  const response = await post("/organization/create", owner, { name, slug });
  expect(response.status).toBe(200);
  const { id } = (await response.json()) as { id: string };
  return { id, name, slug };
}

/** An organization with an owner, an admin and a member. */
async function organizationWithRoles() {
  const owner = await signIn("Olive");
  const org = await createOrganization(owner, "Acme Labs");
  const admin = await signIn("Adam");
  const member = await signIn("Mia");
  await addMember(org.id, admin, "admin");
  await addMember(org.id, member, "member");
  return { org, owner, admin, member };
}

function update(
  user: User | null,
  organizationId: string,
  data: Record<string, unknown>,
) {
  return post("/organization/update", user, { organizationId, data });
}

async function saved(organizationId: string) {
  const [row] = await db
    .select({ name: organizationTable.name, slug: organizationTable.slug })
    .from(organizationTable)
    .where(eq(organizationTable.id, organizationId));
  return row;
}

describe("renaming an organization", () => {
  it("lets the owner change the name and the slug", async () => {
    const { org, owner } = await organizationWithRoles();
    counter += 1;
    const slug = `renamed-${counter}`;

    const response = await update(owner, org.id, {
      name: "  Acme Research  ",
      slug,
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id: org.id,
      name: "Acme Research",
      slug,
    });
    expect(await saved(org.id)).toEqual({ name: "Acme Research", slug });
  });

  it("lets an admin change the name and the slug", async () => {
    const { org, admin } = await organizationWithRoles();
    counter += 1;
    const slug = `admin-renamed-${counter}`;

    const response = await update(admin, org.id, { name: "Acme Ops", slug });

    expect(response.status).toBe(200);
    expect(await saved(org.id)).toEqual({ name: "Acme Ops", slug });
  });

  it("lets the slug stay the same while the name changes", async () => {
    const { org, owner } = await organizationWithRoles();

    const response = await update(owner, org.id, {
      name: "Acme Two",
      slug: org.slug,
    });

    expect(response.status).toBe(200);
    expect(await saved(org.id)).toEqual({ name: "Acme Two", slug: org.slug });
  });

  it("refuses a member with 403 and changes nothing", async () => {
    const { org, member } = await organizationWithRoles();

    const response = await update(member, org.id, {
      name: "Taken Over",
      slug: `taken-over-${counter}`,
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: NOT_ALLOWED_TO_UPDATE,
    });
    expect(await saved(org.id)).toEqual({ name: org.name, slug: org.slug });
  });

  it("refuses someone who is not a member", async () => {
    const { org } = await organizationWithRoles();
    const outsider = await signIn("Otto");

    const response = await update(outsider, org.id, { name: "Mine Now" });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: NOT_A_MEMBER });
    expect(await saved(org.id)).toEqual({ name: org.name, slug: org.slug });
  });

  it("refuses a signed-out request", async () => {
    const { org } = await organizationWithRoles();

    const response = await update(null, org.id, { name: "Anonymous" });

    expect(response.status).toBe(401);
    expect(await saved(org.id)).toEqual({ name: org.name, slug: org.slug });
  });
});

describe("slugs on update", () => {
  it("refuses a slug another organization uses and leaves both as they were", async () => {
    const { org, owner } = await organizationWithRoles();
    const other = await createOrganization(await signIn("Odile"), "Other Co");

    const response = await update(owner, org.id, {
      name: "Acme Renamed",
      slug: other.slug,
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "ORGANIZATION_SLUG_ALREADY_TAKEN",
    });
    expect(await saved(org.id)).toEqual({ name: org.name, slug: org.slug });
    expect(await saved(other.id)).toEqual({
      name: other.name,
      slug: other.slug,
    });
  });

  it.each([
    ["upper case", "Acme-Labs"],
    ["a space", "acme labs"],
    ["a double hyphen", "acme--labs"],
    ["a path", "acme/labs"],
    ["one character", "a"],
    ["too many characters", "a".repeat(49)],
  ])("refuses a slug with %s", async (_, slug) => {
    const { org, owner } = await organizationWithRoles();

    const response = await update(owner, org.id, { slug });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: INVALID_ORGANIZATION,
    });
    expect(await saved(org.id)).toEqual({ name: org.name, slug: org.slug });
  });
});

describe("names on update", () => {
  it.each([
    ["a blank name", "   "],
    ["a name that is too long", "x".repeat(65)],
    ["a name that is not text", 42],
  ])("refuses %s", async (_, name) => {
    const { org, admin } = await organizationWithRoles();

    const response = await update(admin, org.id, { name });

    expect(response.status).toBe(400);
    expect(await saved(org.id)).toEqual({ name: org.name, slug: org.slug });
  });
});
