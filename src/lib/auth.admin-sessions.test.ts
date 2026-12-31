import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { session as sessionTable, user as userTable } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";
import { authHttp, sessionCookieFrom } from "./auth-http-test-utils";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves the admin's view of a user's sessions through real HTTP requests
 * to the auth handler on a PGlite database: an app admin lists a user's
 * sessions without their tokens and signs the user out everywhere (their
 * cookies stop working, but they are not banned), and everyone else is
 * refused with nothing changed.
 */

const BASE_URL = "http://localhost:3000";
const PASSWORD = "correct horse battery staple";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "admin-sessions-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");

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

function signIn(email: string, userAgent = "test-agent") {
  return http.post(
    "/sign-in/email",
    { email, password: PASSWORD },
    { headers: { "user-agent": userAgent } },
  );
}

type Person = { id: string; email: string; cookie: string };

/**
 * Signs up a verified email/password user (with `role` set in the database
 * when given, the way an operator makes an admin) and signs them in.
 */
async function person(name: string, role?: string): Promise<Person> {
  counter += 1;
  const email = `${name.toLowerCase()}-${counter}@example.test`;
  const signUp = await http.post("/sign-up/email", {
    name,
    email,
    password: PASSWORD,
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
  return { id: row.id, email, cookie: sessionCookieFrom(response) ?? "" };
}

/** Signs `user` in once more, from another browser; returns its cookie. */
async function anotherDevice(user: Person, userAgent: string) {
  const response = await signIn(user.email, userAgent);
  expect(response.status).toBe(200);
  return sessionCookieFrom(response) ?? "";
}

function listSessions(by: Person | undefined, userId: string) {
  return http.post(
    "/admin/list-user-sessions",
    { userId },
    { cookie: by?.cookie },
  );
}

function revokeSessions(by: Person | undefined, userId: string) {
  return http.post(
    "/admin/revoke-user-sessions",
    { userId },
    { cookie: by?.cookie },
  );
}

async function sessionRows(userId: string) {
  return db.select().from(sessionTable).where(eq(sessionTable.userId, userId));
}

/** True when `cookie` still signs someone in. */
async function cookieWorks(cookie: string) {
  const response = await http.get("/get-session", { cookie });
  return (await response.json()) !== null;
}

describe("listing a user's sessions", () => {
  it("shows an admin every session of the user, without tokens", async () => {
    const admin = await person("Root", "admin");
    const grace = await person("Grace");
    await anotherDevice(grace, "Mozilla/5.0 (Windows NT 10.0) Firefox/133.0");
    const rows = await sessionRows(grace.id);
    expect(rows).toHaveLength(2);

    const response = await listSessions(admin, grace.id);

    expect(response.status).toBe(200);
    const text = await response.text();
    const body = JSON.parse(text) as { sessions: Record<string, unknown>[] };
    expect(body.sessions.map((s) => s.id).sort()).toEqual(
      rows.map((row) => row.id).sort(),
    );
    for (const session of body.sessions) {
      expect(session).not.toHaveProperty("token");
      expect(session).toHaveProperty("userAgent");
      expect(session).toHaveProperty("expiresAt");
    }
    for (const row of rows) expect(text).not.toContain(row.token);
  });

  it("strips tokens from server-side calls too", async () => {
    const admin = await person("Root", "admin");
    const grace = await person("Grace");
    const [row] = await sessionRows(grace.id);

    const result = await auth.api.listUserSessions({
      headers: new Headers({ cookie: admin.cookie }),
      body: { userId: grace.id },
    });

    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0]).not.toHaveProperty("token");
    expect(JSON.stringify(result)).not.toContain(row.token);
  });

  it("refuses a user without the admin role (403)", async () => {
    const user = await person("Mallory");
    const grace = await person("Grace");

    const response = await listSessions(user, grace.id);

    expect(response.status).toBe(403);
    const [row] = await sessionRows(grace.id);
    expect(await response.text()).not.toContain(row.token);
  });

  it("refuses a signed-out request (401)", async () => {
    const grace = await person("Grace");

    expect((await listSessions(undefined, grace.id)).status).toBe(401);
  });
});

describe("signing a user out everywhere", () => {
  it("ends every session, so the user's cookies stop working", async () => {
    const admin = await person("Root", "admin");
    const grace = await person("Grace");
    const laptop = await anotherDevice(grace, "Laptop browser");
    expect(await cookieWorks(grace.cookie)).toBe(true);
    expect(await cookieWorks(laptop)).toBe(true);

    const response = await revokeSessions(admin, grace.id);

    expect(response.status).toBe(200);
    expect(await sessionRows(grace.id)).toEqual([]);
    expect(await cookieWorks(grace.cookie)).toBe(false);
    expect(await cookieWorks(laptop)).toBe(false);
    // The admin is still signed in.
    expect(await cookieWorks(admin.cookie)).toBe(true);
  });

  it("does not ban the user: they can sign in again", async () => {
    const admin = await person("Root", "admin");
    const grace = await person("Grace");

    expect((await revokeSessions(admin, grace.id)).status).toBe(200);

    const [row] = await db
      .select({ banned: userTable.banned })
      .from(userTable)
      .where(eq(userTable.id, grace.id));
    expect(row.banned).toBeFalsy();
    const again = await signIn(grace.email);
    expect(again.status).toBe(200);
    expect(await cookieWorks(sessionCookieFrom(again) ?? "")).toBe(true);
  });

  it("refuses a user without the admin role (403) and changes nothing", async () => {
    const user = await person("Mallory");
    const grace = await person("Grace");

    const response = await revokeSessions(user, grace.id);

    expect(response.status).toBe(403);
    expect(await sessionRows(grace.id)).toHaveLength(1);
    expect(await cookieWorks(grace.cookie)).toBe(true);
  });

  it("refuses a signed-out request (401) and changes nothing", async () => {
    const grace = await person("Grace");

    expect((await revokeSessions(undefined, grace.id)).status).toBe(401);
    expect(await cookieWorks(grace.cookie)).toBe(true);
  });

  it("refuses a request from an untrusted origin (403)", async () => {
    const admin = await person("Root", "admin");
    const grace = await person("Grace");

    const response = await http.post(
      "/admin/revoke-user-sessions",
      { userId: grace.id },
      { cookie: admin.cookie, headers: { origin: "https://evil.example" } },
    );

    expect(response.status).toBe(403);
    expect(await cookieWorks(grace.cookie)).toBe(true);
  });
});
