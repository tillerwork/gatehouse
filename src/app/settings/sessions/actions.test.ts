import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { session as sessionTable } from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";

// The actions run against the app's real `auth` instance on a PGlite
// database, so these tests prove what Better Auth and the app enforce, not a
// mock of them: a revoked session really stops authenticating.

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
vi.stubEnv("BETTER_AUTH_SECRET", "sessions-action-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { revokeOtherSessions, revokeSession } = await import("./actions");
const { listActiveSessions, UnauthorizedError } = await import("@/lib/session");
const { auth } = await import("@/lib/auth");
const { createTestAuth, createTestSession } =
  await import("@/lib/auth-test-utils");

function database(): TestDb {
  if (!testDb.current) throw new Error("test database was not created");
  return testDb.current;
}

type Login = Awaited<ReturnType<typeof createTestSession>>;

/** A new user signed in on `devices` devices; the first one makes requests. */
async function signInOn(devices: number) {
  const first = await createTestSession(database(), {
    email: `sessions-${crypto.randomUUID()}@example.test`,
  });
  const { test } = await createTestAuth(database()).$context;
  const logins: Login[] = [first];
  for (let i = 1; i < devices; i += 1) {
    logins.push(await test.login({ userId: first.user.id }));
  }
  requestHeaders.current = first.headers;
  return logins;
}

/** Whether `login`'s session cookie still signs anyone in. */
async function stillSignedIn(login: Login) {
  const found = await auth.api.getSession({ headers: login.headers });
  return found?.session.id === login.session.id;
}

beforeEach(() => {
  requestHeaders.current = new Headers();
  refresh.mockClear();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe("revokeSession", () => {
  it("rejects a signed-out request", async () => {
    await expect(revokeSession("any-id")).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it("rejects a forged session cookie", async () => {
    requestHeaders.current = new Headers({
      cookie: `${SESSION_COOKIE_NAME}=made-up.forged-signature`,
    });

    await expect(revokeSession("any-id")).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it("ends another session, which then no longer authenticates", async () => {
    const [current, other, third] = await signInOn(3);

    await expect(revokeSession(other.session.id)).resolves.toEqual({
      ok: true,
    });

    expect(await stillSignedIn(other)).toBe(false);
    expect(await stillSignedIn(current)).toBe(true);
    expect(await stillSignedIn(third)).toBe(true);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("refuses to end the session making the request", async () => {
    const [current] = await signInOn(2);

    await expect(revokeSession(current.session.id)).resolves.toEqual({
      ok: false,
      error:
        "That is the session you are using now. Sign out to end it instead.",
    });

    expect(await stillSignedIn(current)).toBe(true);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("cannot end someone else's session", async () => {
    const [victim] = await signInOn(1);
    await signInOn(1); // the attacker, now making requests

    await expect(revokeSession(victim.session.id)).resolves.toEqual({
      ok: false,
      error: "That session has already ended or isn't yours.",
    });

    expect(await stillSignedIn(victim)).toBe(true);
  });

  it("answers not-found for an unknown or non-string id", async () => {
    await signInOn(1);

    for (const id of ["no-such-session", "", 42, null, { id: "x" }]) {
      await expect(revokeSession(id)).resolves.toEqual({
        ok: false,
        error: "That session has already ended or isn't yours.",
      });
    }
  });

  it("asks an old session to sign in again first", async () => {
    const [current, other] = await signInOn(2);
    await database()
      .update(sessionTable)
      .set({ createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) })
      .where(eq(sessionTable.id, current.session.id));

    await expect(revokeSession(other.session.id)).resolves.toEqual({
      ok: false,
      error:
        "For your security, sign out and sign in again before ending sessions.",
    });

    expect(await stillSignedIn(other)).toBe(true);
  });
});

describe("revokeOtherSessions", () => {
  it("rejects a signed-out request", async () => {
    await expect(revokeOtherSessions()).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it("ends every other session and keeps the current one", async () => {
    const [current, ...others] = await signInOn(4);

    await expect(revokeOtherSessions()).resolves.toEqual({ ok: true });

    expect(await stillSignedIn(current)).toBe(true);
    for (const other of others) {
      expect(await stillSignedIn(other)).toBe(false);
    }
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("leaves other users' sessions alone", async () => {
    const [bystander] = await signInOn(1);
    await signInOn(2);

    await revokeOtherSessions();

    expect(await stillSignedIn(bystander)).toBe(true);
  });
});

describe("listActiveSessions", () => {
  it("lists only the user's own sessions, this device first", async () => {
    const [current, ...others] = await signInOn(3);
    await signInOn(1); // someone else
    requestHeaders.current = current.headers;

    const result = await listActiveSessions();

    if (result.status !== "ok") throw new Error("expected sessions");
    expect(result.sessions.map((s) => s.id).sort()).toEqual(
      [current, ...others].map((login) => login.session.id).sort(),
    );
    expect(result.sessions[0]).toMatchObject({
      id: current.session.id,
      current: true,
    });
    expect(result.sessions.filter((s) => s.current)).toHaveLength(1);
  });

  it("never hands out session tokens", async () => {
    const logins = await signInOn(2);

    const result = await listActiveSessions();

    if (result.status !== "ok") throw new Error("expected sessions");
    const serialized = JSON.stringify(result);
    for (const login of logins) {
      expect(serialized).not.toContain(login.token);
    }
    for (const session of result.sessions) {
      expect(Object.keys(session).sort()).toEqual([
        "createdAt",
        "current",
        "id",
        "updatedAt",
        "userAgent",
      ]);
    }
  });

  it("drops revoked sessions from the list", async () => {
    const [current, other] = await signInOn(2);

    await revokeSession(other.session.id);
    const result = await listActiveSessions();

    if (result.status !== "ok") throw new Error("expected sessions");
    expect(result.sessions.map((s) => s.id)).toEqual([current.session.id]);
  });

  it("reports not-fresh for a session older than a day", async () => {
    const [current] = await signInOn(1);
    await database()
      .update(sessionTable)
      .set({ createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) })
      .where(eq(sessionTable.id, current.session.id));

    await expect(listActiveSessions()).resolves.toEqual({
      status: "not-fresh",
    });
  });

  it("rejects a signed-out request", async () => {
    await expect(listActiveSessions()).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });
});
