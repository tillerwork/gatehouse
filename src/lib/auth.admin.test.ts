import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { authHttp, sessionCookieFrom } from "@/lib/auth-http-test-utils";
import { session as sessionTable, user as userTable } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves the admin plugin setup through real HTTP requests to the auth
 * handler on a PGlite database: only the app `admin` role may list or ban
 * users, a banned user is signed out and cannot sign in, unbanning (or the
 * ban expiring) restores access, admins can list a user's sessions (never
 * with their tokens) and end all of them, and impersonation is off for
 * everyone.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "admin-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");
const { BANNED_USER_MESSAGE } = await import("./admin-plugin");

const PASSWORD = "correct horse battery staple";

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
const http = authHttp(() => auth, BASE_URL);
let counter = 0;

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db, { mailer: createMemoryMailer() });
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

function send(
  method: "GET" | "POST",
  path: string,
  { cookie = "", body }: { cookie?: string; body?: unknown } = {},
) {
  return method === "POST"
    ? http.post(path, body, { cookie })
    : http.get(path, { cookie });
}

/** The `name=value` session cookie from a response, or `""`. */
function sessionCookie(response: Response): string {
  return sessionCookieFrom(response) ?? "";
}

function signIn(email: string) {
  return send("POST", "/sign-in/email", {
    body: { email, password: PASSWORD },
  });
}

type Person = { id: string; email: string; cookie: string };

/**
 * Signs up a verified email/password user (with `role` set in the database
 * when given, the way an operator makes an admin) and signs them in.
 */
async function person(name: string, role?: string): Promise<Person> {
  counter += 1;
  const email = `${name.toLowerCase()}-${counter}@example.test`;
  const signUp = await send("POST", "/sign-up/email", {
    body: { name, email, password: PASSWORD },
  });
  expect(signUp.status).toBe(200);
  await db
    .update(userTable)
    .set({ emailVerified: true, ...(role ? { role } : {}) })
    .where(eq(userTable.email, email));
  const response = await signIn(email);
  expect(response.status).toBe(200);
  const [row] = await db
    .select({ id: userTable.id })
    .from(userTable)
    .where(eq(userTable.email, email));
  return { id: row.id, email, cookie: sessionCookie(response) };
}

async function userRow(id: string) {
  const [row] = await db.select().from(userTable).where(eq(userTable.id, id));
  return row;
}

async function sessionCount(userId: string) {
  const rows = await db
    .select({ id: sessionTable.id })
    .from(sessionTable)
    .where(eq(sessionTable.userId, userId));
  return rows.length;
}

function ban(by: Person, userId: string, extra: object = {}) {
  return send("POST", "/admin/ban-user", {
    cookie: by.cookie,
    body: { userId, banReason: "Spam", ...extra },
  });
}

function unban(by: Person, userId: string) {
  return send("POST", "/admin/unban-user", {
    cookie: by.cookie,
    body: { userId },
  });
}

describe("roles", () => {
  it("gives every new user the plain `user` role", async () => {
    const ada = await person("Ada");

    expect((await userRow(ada.id)).role).toBe("user");
  });

  it("does not let a user make themselves an admin", async () => {
    const ada = await person("Ada");

    const response = await send("POST", "/update-user", {
      cookie: ada.cookie,
      body: { role: "admin" },
    });

    expect(response.status).toBe(400);
    expect((await userRow(ada.id)).role).toBe("user");
  });

  it("does not let an admin change roles (not part of the admin role)", async () => {
    const admin = await person("Root", "admin");
    const ada = await person("Ada");

    const response = await send("POST", "/admin/set-role", {
      cookie: admin.cookie,
      body: { userId: ada.id, role: "admin" },
    });

    expect(response.status).toBe(403);
    expect((await userRow(ada.id)).role).toBe("user");
  });
});

describe("listing users", () => {
  it("refuses a signed-out request", async () => {
    const response = await send("GET", "/admin/list-users");

    expect(response.status).toBe(401);
  });

  it("refuses a user without the admin role", async () => {
    const ada = await person("Ada");

    const response = await send("GET", "/admin/list-users", {
      cookie: ada.cookie,
    });

    expect(response.status).toBe(403);
  });

  it("refuses an organization admin who is not an app admin", async () => {
    const ada = await person("Ada");
    const created = await send("POST", "/organization/create", {
      cookie: ada.cookie,
      body: { name: "Acme Labs", slug: `acme-${counter}` },
    });
    expect(created.status).toBe(200);

    const response = await send("GET", "/admin/list-users", {
      cookie: ada.cookie,
    });

    expect(response.status).toBe(403);
  });

  it("lets an admin search users by email, with a total for paging", async () => {
    const admin = await person("Root", "admin");
    const grace = await person("Grace");

    const response = await send(
      "GET",
      `/admin/list-users?${new URLSearchParams({
        searchValue: grace.email,
        searchField: "email",
        searchOperator: "contains",
        limit: "20",
      })}`,
      { cookie: admin.cookie },
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      users: { id: string; email: string }[];
      total: number;
    };
    expect(body.total).toBe(1);
    expect(body.users.map((u) => u.id)).toEqual([grace.id]);
    expect(JSON.stringify(body)).not.toContain(PASSWORD);
  });
});

describe("banning", () => {
  it("refuses a user without the admin role", async () => {
    const ada = await person("Ada");
    const grace = await person("Grace");

    const response = await ban(ada, grace.id);

    expect(response.status).toBe(403);
    expect((await userRow(grace.id)).banned).toBe(false);
  });

  it("signs the banned user out everywhere and keeps the reason", async () => {
    const admin = await person("Root", "admin");
    const grace = await person("Grace");
    expect(await sessionCount(grace.id)).toBe(1);

    const response = await ban(admin, grace.id, { banReason: "Spamming" });

    expect(response.status).toBe(200);
    const row = await userRow(grace.id);
    expect(row.banned).toBe(true);
    expect(row.banReason).toBe("Spamming");
    expect(row.banExpires).toBeNull();
    expect(await sessionCount(grace.id)).toBe(0);
    const check = await send("GET", "/get-session", { cookie: grace.cookie });
    expect(await check.json()).toBeNull();
  });

  it("stops a banned user from signing in", async () => {
    const admin = await person("Root", "admin");
    const grace = await person("Grace");
    await ban(admin, grace.id);

    const response = await signIn(grace.email);

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "BANNED_USER",
      message: BANNED_USER_MESSAGE,
    });
    expect(sessionCookie(response)).toBe("");
    expect(await sessionCount(grace.id)).toBe(0);
  });

  it("sets an expiry when one is given", async () => {
    const admin = await person("Root", "admin");
    const grace = await person("Grace");
    const before = Date.now();

    await ban(admin, grace.id, { banExpiresIn: 60 * 60 * 24 });

    const expires = (await userRow(grace.id)).banExpires;
    expect(expires).toBeInstanceOf(Date);
    const ms = (expires as Date).getTime() - before;
    expect(ms).toBeGreaterThan(60 * 60 * 23 * 1000);
    expect(ms).toBeLessThanOrEqual(60 * 60 * 24 * 1000 + 5_000);
  });

  it("lets a user sign in again once the ban has expired", async () => {
    const admin = await person("Root", "admin");
    const grace = await person("Grace");
    await ban(admin, grace.id, { banExpiresIn: 60 });
    await db
      .update(userTable)
      .set({ banExpires: new Date(Date.now() - 1_000) })
      .where(eq(userTable.id, grace.id));

    const response = await signIn(grace.email);

    expect(response.status).toBe(200);
    expect((await userRow(grace.id)).banned).toBe(false);
  });

  it("does not let an admin ban themselves", async () => {
    const admin = await person("Root", "admin");

    const response = await ban(admin, admin.id);

    expect(response.status).toBe(400);
    expect((await userRow(admin.id)).banned).toBe(false);
  });
});

describe("unbanning", () => {
  it("refuses a user without the admin role", async () => {
    const admin = await person("Root", "admin");
    const ada = await person("Ada");
    const grace = await person("Grace");
    await ban(admin, grace.id);

    const response = await unban(ada, grace.id);

    expect(response.status).toBe(403);
    expect((await userRow(grace.id)).banned).toBe(true);
  });

  it("restores access: the user can sign in again", async () => {
    const admin = await person("Root", "admin");
    const grace = await person("Grace");
    await ban(admin, grace.id);
    expect((await signIn(grace.email)).status).toBe(403);

    const response = await unban(admin, grace.id);

    expect(response.status).toBe(200);
    const row = await userRow(grace.id);
    expect(row).toMatchObject({
      banned: false,
      banReason: null,
      banExpires: null,
    });
    const again = await signIn(grace.email);
    expect(again.status).toBe(200);
    expect(sessionCookie(again)).not.toBe("");
  });
});

describe("a user's sessions", () => {
  function listSessions(by: Person | null, userId: string) {
    return send("POST", "/admin/list-user-sessions", {
      cookie: by?.cookie ?? "",
      body: { userId },
    });
  }

  function revokeSessions(by: Person | null, userId: string) {
    return send("POST", "/admin/revoke-user-sessions", {
      cookie: by?.cookie ?? "",
      body: { userId },
    });
  }

  async function sessionTokens(userId: string) {
    const rows = await db
      .select({ token: sessionTable.token })
      .from(sessionTable)
      .where(eq(sessionTable.userId, userId));
    return rows.map((row) => row.token);
  }

  it("refuses signed-out requests", async () => {
    const grace = await person("Grace");

    expect((await listSessions(null, grace.id)).status).toBe(401);
    expect((await revokeSessions(null, grace.id)).status).toBe(401);
    expect(await sessionCount(grace.id)).toBe(1);
  });

  it("refuses a user without the admin role, changing nothing", async () => {
    const ada = await person("Ada");
    const grace = await person("Grace");

    const list = await listSessions(ada, grace.id);
    const revoke = await revokeSessions(ada, grace.id);

    expect(list.status).toBe(403);
    expect(JSON.stringify(await list.json())).not.toContain(
      (await sessionTokens(grace.id))[0],
    );
    expect(revoke.status).toBe(403);
    expect(await sessionCount(grace.id)).toBe(1);
    const check = await send("GET", "/get-session", { cookie: grace.cookie });
    expect(await check.json()).not.toBeNull();
  });

  it("lists every session of the user for an admin, without tokens", async () => {
    const admin = await person("Root", "admin");
    const grace = await person("Grace");
    await signIn(grace.email);
    const tokens = await sessionTokens(grace.id);
    expect(tokens).toHaveLength(2);

    const response = await listSessions(admin, grace.id);

    expect(response.status).toBe(200);
    const text = await response.text();
    const body = JSON.parse(text) as {
      sessions: Array<Record<string, unknown>>;
    };
    expect(body.sessions).toHaveLength(2);
    for (const session of body.sessions) {
      expect(session).not.toHaveProperty("token");
      expect(session).toMatchObject({ userId: grace.id });
      expect(session).toHaveProperty("expiresAt");
    }
    for (const token of tokens) expect(text).not.toContain(token);
  });

  it("keeps tokens out of the server-side API too", async () => {
    const admin = await person("Root", "admin");
    const grace = await person("Grace");
    const [token] = await sessionTokens(grace.id);

    const result = await auth.api.listUserSessions({
      headers: new Headers({ cookie: admin.cookie }),
      body: { userId: grace.id },
    });

    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0]).not.toHaveProperty("token");
    expect(JSON.stringify(result)).not.toContain(token);
  });

  it("signs the user out everywhere without banning them", async () => {
    const admin = await person("Root", "admin");
    const grace = await person("Grace");
    const second = sessionCookie(await signIn(grace.email));
    expect(await sessionCount(grace.id)).toBe(2);

    const response = await revokeSessions(admin, grace.id);

    expect(response.status).toBe(200);
    expect(await sessionCount(grace.id)).toBe(0);
    for (const cookie of [grace.cookie, second]) {
      const check = await send("GET", "/get-session", { cookie });
      expect(await check.json()).toBeNull();
    }
    expect((await userRow(grace.id)).banned).toBe(false);
    expect((await signIn(grace.email)).status).toBe(200);
    const adminCheck = await send("GET", "/get-session", {
      cookie: admin.cookie,
    });
    expect(await adminCheck.json()).not.toBeNull();
  });
});

describe("impersonation", () => {
  it("is refused even to an admin", async () => {
    const admin = await person("Root", "admin");
    const grace = await person("Grace");

    const response = await send("POST", "/admin/impersonate-user", {
      cookie: admin.cookie,
      body: { userId: grace.id },
    });

    expect(response.status).toBe(403);
    expect(sessionCookie(response)).toBe("");
    const sessions = await db
      .select({ impersonatedBy: sessionTable.impersonatedBy })
      .from(sessionTable)
      .where(eq(sessionTable.userId, grace.id));
    expect(sessions.every((row) => row.impersonatedBy === null)).toBe(true);
  });
});
