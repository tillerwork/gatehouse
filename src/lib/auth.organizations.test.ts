import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  member as memberTable,
  organization as organizationTable,
  session as sessionTable,
} from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import {
  INVALID_ORGANIZATION,
  ORGANIZATION_CREATOR_ROLE,
} from "@/lib/organizations";
import { nextTestClientIp } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves the organization basics through real HTTP requests to the auth
 * handler on a PGlite database: the creator becomes the owner, slugs are
 * unique (in Better Auth and in the database), bad slugs are refused, the
 * active organization is stored on the session, and nobody can list or
 * switch to an organization they are not a member of.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "organizations-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");
const { createTestAuth, createTestSession } = await import("./auth-test-utils");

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

/** A signed-in user: their ids and the cookie a browser would send. */
async function signIn() {
  const login = await createTestSession(db, {
    email: `user-${crypto.randomUUID()}@example.test`,
  });
  return {
    userId: login.user.id,
    sessionId: login.session.id,
    cookie: login.headers.get("cookie") ?? "",
  };
}

type User = Awaited<ReturnType<typeof signIn>>;

/** Sends a request from the app's own origin, as the browser client does. */
async function request(
  method: "GET" | "POST",
  path: string,
  { user, body }: { user?: User; body?: unknown } = {},
) {
  return auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      method,
      headers: {
        origin: BASE_URL,
        "x-forwarded-for": nextTestClientIp(),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(user ? { cookie: user.cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

let slugCounter = 0;
function uniqueSlug(base = "acme") {
  slugCounter += 1;
  return `${base}-${slugCounter}`;
}

async function createOrganization(user: User, name: string, slug: string) {
  const response = await request("POST", "/organization/create", {
    user,
    body: { name, slug },
  });
  expect(response.status).toBe(200);
  return (await response.json()) as { id: string; name: string; slug: string };
}

async function activeOrganizationIdOf(sessionId: string) {
  const [row] = await db
    .select({ activeOrganizationId: sessionTable.activeOrganizationId })
    .from(sessionTable)
    .where(eq(sessionTable.id, sessionId));
  return row?.activeOrganizationId ?? null;
}

describe("creating an organization", () => {
  it("makes the creator its only member, with the owner role", async () => {
    const user = await signIn();
    const slug = uniqueSlug();

    const org = await createOrganization(user, "Acme Labs", slug);

    expect(org).toMatchObject({ name: "Acme Labs", slug });
    const members = await db
      .select()
      .from(memberTable)
      .where(eq(memberTable.organizationId, org.id));
    expect(members).toHaveLength(1);
    expect(members[0]).toMatchObject({
      userId: user.userId,
      role: ORGANIZATION_CREATOR_ROLE,
    });
    expect(ORGANIZATION_CREATOR_ROLE).toBe("owner");
  });

  it("trims the name", async () => {
    const user = await signIn();

    const org = await createOrganization(user, "  Padded  ", uniqueSlug());

    expect(org.name).toBe("Padded");
  });

  it("answers 401 to a signed-out request and saves nothing", async () => {
    const slug = uniqueSlug("signed-out");

    const response = await request("POST", "/organization/create", {
      body: { name: "Nobody's", slug },
    });

    expect(response.status).toBe(401);
    const rows = await db
      .select()
      .from(organizationTable)
      .where(eq(organizationTable.slug, slug));
    expect(rows).toHaveLength(0);
  });

  it("refuses a request from an untrusted origin", async () => {
    const user = await signIn();
    const slug = uniqueSlug("cross-site");

    const response = await auth.handler(
      new Request(`${BASE_URL}/api/auth/organization/create`, {
        method: "POST",
        headers: {
          origin: "https://evil.example",
          "content-type": "application/json",
          "x-forwarded-for": nextTestClientIp(),
          cookie: user.cookie,
        },
        body: JSON.stringify({ name: "Evil", slug }),
      }),
    );

    expect(response.status).toBe(403);
    const rows = await db
      .select()
      .from(organizationTable)
      .where(eq(organizationTable.slug, slug));
    expect(rows).toHaveLength(0);
  });
});

describe("slugs", () => {
  it("are unique: a second organization cannot take a slug", async () => {
    const first = await signIn();
    const second = await signIn();
    const slug = uniqueSlug();
    await createOrganization(first, "First", slug);

    const response = await request("POST", "/organization/create", {
      user: second,
      body: { name: "Second", slug },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "ORGANIZATION_ALREADY_EXISTS",
    });
    const rows = await db
      .select()
      .from(organizationTable)
      .where(eq(organizationTable.slug, slug));
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("First");
  });

  it("are unique in the database too, so a race cannot create two", async () => {
    const slug = uniqueSlug();
    await db.insert(organizationTable).values({
      id: crypto.randomUUID(),
      name: "One",
      slug,
      createdAt: new Date(),
    });

    await expect(
      db.insert(organizationTable).values({
        id: crypto.randomUUID(),
        name: "Two",
        slug,
        createdAt: new Date(),
      }),
    ).rejects.toThrow();
  });

  it("can be checked before creating", async () => {
    const user = await signIn();
    const slug = uniqueSlug();

    const free = await request("POST", "/organization/check-slug", {
      user,
      body: { slug },
    });
    expect(free.status).toBe(200);

    await createOrganization(user, "Taken", slug);
    const taken = await request("POST", "/organization/check-slug", {
      user,
      body: { slug },
    });
    expect(taken.status).toBe(400);
    expect(await taken.json()).toMatchObject({
      code: "ORGANIZATION_SLUG_ALREADY_TAKEN",
    });
  });

  it.each([
    ["upper case", "Acme"],
    ["a slash", "acme/admin"],
    ["dots", "../admin"],
    ["spaces", "acme labs"],
    ["a leading hyphen", "-acme"],
    ["a double hyphen", "acme--labs"],
    ["one character", "a"],
    ["too many characters", "a".repeat(49)],
  ])("refuses a slug with %s", async (_, slug) => {
    const user = await signIn();

    const response = await request("POST", "/organization/create", {
      user,
      body: { name: "Bad slug", slug },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: INVALID_ORGANIZATION,
    });
    const rows = await db
      .select()
      .from(organizationTable)
      .where(eq(organizationTable.slug, slug));
    expect(rows).toHaveLength(0);
  });

  it("refuses a blank name", async () => {
    const user = await signIn();

    const response = await request("POST", "/organization/create", {
      user,
      body: { name: "   ", slug: uniqueSlug() },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: INVALID_ORGANIZATION,
    });
  });

  it("refuses an invalid slug on update as well", async () => {
    const user = await signIn();
    const slug = uniqueSlug();
    const org = await createOrganization(user, "Acme", slug);

    const response = await request("POST", "/organization/update", {
      user,
      body: { organizationId: org.id, data: { slug: "Not/Valid" } },
    });

    expect(response.status).toBe(400);
    const [row] = await db
      .select()
      .from(organizationTable)
      .where(eq(organizationTable.id, org.id));
    expect(row.slug).toBe(slug);
  });
});

describe("the active organization", () => {
  it("is stored on the session when an organization is created", async () => {
    const user = await signIn();
    expect(await activeOrganizationIdOf(user.sessionId)).toBeNull();

    const org = await createOrganization(user, "Acme", uniqueSlug());

    expect(await activeOrganizationIdOf(user.sessionId)).toBe(org.id);
    const response = await request("GET", "/get-session", { user });
    const body = (await response.json()) as {
      session: { activeOrganizationId: string | null };
    };
    expect(body.session.activeOrganizationId).toBe(org.id);
  });

  it("switches with set-active and is stored on the session", async () => {
    const user = await signIn();
    const first = await createOrganization(user, "First", uniqueSlug());
    const second = await createOrganization(user, "Second", uniqueSlug());
    expect(await activeOrganizationIdOf(user.sessionId)).toBe(second.id);

    const response = await request("POST", "/organization/set-active", {
      user,
      body: { organizationId: first.id },
    });

    expect(response.status).toBe(200);
    expect(await activeOrganizationIdOf(user.sessionId)).toBe(first.id);
  });

  it("belongs to one session: another device keeps its own", async () => {
    const user = await signIn();
    const first = await createOrganization(user, "First", uniqueSlug());
    const second = await createOrganization(user, "Second", uniqueSlug());
    const { test } = await createTestAuth(db).$context;
    const otherDevice = await test.login({ userId: user.userId });
    const other: User = {
      userId: user.userId,
      sessionId: otherDevice.session.id,
      cookie: otherDevice.headers.get("cookie") ?? "",
    };

    await request("POST", "/organization/set-active", {
      user: other,
      body: { organizationId: first.id },
    });

    expect(await activeOrganizationIdOf(other.sessionId)).toBe(first.id);
    expect(await activeOrganizationIdOf(user.sessionId)).toBe(second.id);
  });

  it("cannot be an organization the user is not a member of", async () => {
    const owner = await signIn();
    const outsider = await signIn();
    const org = await createOrganization(owner, "Private", uniqueSlug());

    const response = await request("POST", "/organization/set-active", {
      user: outsider,
      body: { organizationId: org.id },
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION",
    });
    expect(await activeOrganizationIdOf(outsider.sessionId)).toBeNull();
  });

  it("cannot be set by a signed-out request", async () => {
    const owner = await signIn();
    const org = await createOrganization(owner, "Acme", uniqueSlug());

    const response = await request("POST", "/organization/set-active", {
      body: { organizationId: org.id },
    });

    expect(response.status).toBe(401);
  });
});

describe("listing organizations", () => {
  it("lists only the organizations the user is a member of", async () => {
    const user = await signIn();
    const other = await signIn();
    const mine = await createOrganization(user, "Mine", uniqueSlug());
    await createOrganization(other, "Theirs", uniqueSlug());

    const response = await request("GET", "/organization/list", { user });

    expect(response.status).toBe(200);
    const list = (await response.json()) as { id: string }[];
    expect(list.map((org) => org.id)).toEqual([mine.id]);
  });

  it("answers 401 to a signed-out request", async () => {
    const response = await request("GET", "/organization/list");

    expect(response.status).toBe(401);
  });
});
