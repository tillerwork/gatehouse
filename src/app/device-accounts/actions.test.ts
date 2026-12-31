import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { session as sessionTable, user as userTable } from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";
import { nextTestClientIp } from "@/lib/test-client-ip";

// The actions and the route handler run against the app's real `auth`
// instance on a PGlite database, with this browser's cookies as the request
// headers, so these tests prove what Better Auth and the app enforce. In the
// app, `nextCookies` hands the cookies Better Auth sets to Next.js; it loads
// `next/headers` from inside Better Auth, out of reach of `vi.mock`, so the
// tests take the same `Set-Cookie` headers from Better Auth's answer
// (`returnHeaders`) and apply them to the browser's cookie jar.

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const request = vi.hoisted(() => ({
  headers: new Headers(),
  setCookies: [] as string[],
}));
vi.mock("next/headers", () => ({
  headers: async () => request.headers,
}));

const testDb = vi.hoisted(() => ({ current: undefined as TestDb | undefined }));
vi.mock("@/lib/db", async () => {
  const { createTestDb } = await import("@/lib/db/test-utils");
  testDb.current = await createTestDb();
  return { db: testDb.current };
});

const BASE_URL = "http://localhost:3000";
const PASSWORD = "correct horse battery staple";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "device-accounts-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { signOutAccount, switchAccount } = await import("./actions");
const { GET } = await import("@/app/api/device-accounts/route");
const { listDeviceAccounts, UnauthorizedError } = await import("@/lib/session");
const { auth } = await import("@/lib/auth");

/**
 * Lets `auth.api[name]` run as before, and records the `Set-Cookie` headers
 * of its answer, which `nextCookies` would pass to Next.js.
 */
function captureCookies(name: "setActiveSession" | "revokeDeviceSession") {
  const api = auth.api as unknown as Record<
    string,
    (input: Record<string, unknown>) => Promise<unknown>
  >;
  const original = api[name].bind(auth.api);
  vi.spyOn(api, name).mockImplementation(async (input) => {
    const { headers, response } = (await original({
      ...input,
      returnHeaders: true,
    })) as { headers: Headers; response: unknown };
    request.setCookies.push(...headers.getSetCookie());
    return response;
  });
}
captureCookies("setActiveSession");
captureCookies("revokeDeviceSession");

function database(): TestDb {
  if (!testDb.current) throw new Error("test database was not created");
  return testDb.current;
}

/** The cookies a browser holds. */
class CookieJar {
  readonly cookies = new Map<string, string>();

  applyResponse(response: Response) {
    this.applySetCookies(response.headers.getSetCookie());
  }

  /** Applies the cookies the last action set. */
  applyActionCookies() {
    this.applySetCookies(request.setCookies);
  }

  private applySetCookies(setCookies: string[]) {
    for (const header of setCookies) {
      const [pair, ...parts] = header.split(";").map((part) => part.trim());
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      const expired = parts.some((part) => part.toLowerCase() === "max-age=0");
      if (expired || !value) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  headers() {
    return new Headers({
      cookie: [...this.cookies].map(([n, v]) => `${n}=${v}`).join("; "),
    });
  }
}

let counter = 0;

/** A new verified user signed in within `jar`; returns their email and session id. */
async function signIn(jar: CookieJar, label: string) {
  counter += 1;
  const email = `${label}-${counter}@example.test`;
  await auth.api.signUpEmail({
    body: { name: `${label} ${counter}`, email, password: PASSWORD },
  });
  await database()
    .update(userTable)
    .set({ emailVerified: true })
    .where(eq(userTable.email, email));
  const response = await auth.handler(
    new Request(`${BASE_URL}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        origin: BASE_URL,
        "content-type": "application/json",
        "x-forwarded-for": nextTestClientIp(),
        cookie: jar.headers().get("cookie") ?? "",
      },
      body: JSON.stringify({ email, password: PASSWORD }),
    }),
  );
  expect(response.status).toBe(200);
  jar.applyResponse(response);
  const { token } = (await response.json()) as { token: string };
  const [row] = await database()
    .select()
    .from(sessionTable)
    .where(eq(sessionTable.token, token));
  return { email, sessionId: row.id, token };
}

/** Makes `jar` the browser the next action or route call comes from. */
function from(jar: CookieJar) {
  request.headers = jar.headers();
  request.setCookies = [];
}

async function activeEmail(jar: CookieJar) {
  const found = await auth.api.getSession({ headers: jar.headers() });
  return found?.user.email ?? null;
}

beforeEach(() => {
  request.headers = new Headers();
  request.setCookies = [];
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe("listDeviceAccounts and GET /api/device-accounts", () => {
  it("lists this browser's accounts, current first, without tokens", async () => {
    const jar = new CookieJar();
    const first = await signIn(jar, "first");
    const second = await signIn(jar, "second");
    from(jar);

    const accounts = await listDeviceAccounts();

    expect(accounts.map((a) => [a.email, a.current])).toEqual([
      [second.email, true],
      [first.email, false],
    ]);
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ accounts });
    expect(body).not.toContain(first.token);
    expect(body).not.toContain(second.token);
  });

  it("leaves out banned accounts", async () => {
    const jar = new CookieJar();
    const first = await signIn(jar, "banned");
    const second = await signIn(jar, "fine");
    await database()
      .update(userTable)
      .set({ banned: true })
      .where(eq(userTable.email, first.email));
    from(jar);

    const accounts = await listDeviceAccounts();

    expect(accounts.map((a) => a.email)).toEqual([second.email]);
  });

  it("answers 401 to a signed-out request", async () => {
    const response = await GET();

    expect(response.status).toBe(401);
    await expect(listDeviceAccounts()).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });
});

describe("switchAccount", () => {
  it("rejects a signed-out request", async () => {
    await expect(switchAccount("any-id")).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it("switches between two accounts in one browser", async () => {
    const jar = new CookieJar();
    const first = await signIn(jar, "first");
    const second = await signIn(jar, "second");
    expect(await activeEmail(jar)).toBe(second.email);

    from(jar);
    expect(await switchAccount(first.sessionId)).toEqual({ ok: true });
    jar.applyActionCookies();
    expect(
      request.setCookies.some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)),
    ).toBe(true);
    expect(await activeEmail(jar)).toBe(first.email);

    from(jar);
    expect(await switchAccount(second.sessionId)).toEqual({ ok: true });
    jar.applyActionCookies();
    expect(await activeEmail(jar)).toBe(second.email);
  });

  it("refuses a session of another browser", async () => {
    const jar = new CookieJar();
    const mine = await signIn(jar, "mine");
    const theirs = await signIn(new CookieJar(), "theirs");

    from(jar);
    const result = await switchAccount(theirs.sessionId);

    expect(result).toMatchObject({ ok: false });
    expect(request.setCookies).toEqual([]);
    expect(await activeEmail(jar)).toBe(mine.email);
  });

  it("refuses a banned account", async () => {
    const jar = new CookieJar();
    const first = await signIn(jar, "banned");
    const second = await signIn(jar, "fine");
    await database()
      .update(userTable)
      .set({ banned: true })
      .where(eq(userTable.email, first.email));

    from(jar);
    const result = await switchAccount(first.sessionId);

    expect(result).toMatchObject({ ok: false });
    jar.applyActionCookies();
    expect(await activeEmail(jar)).toBe(second.email);
  });

  it.each([undefined, null, 42, "", { id: "x" }])(
    "refuses a malformed id %j",
    async (input) => {
      const jar = new CookieJar();
      await signIn(jar, "input");
      from(jar);

      expect(await switchAccount(input)).toMatchObject({ ok: false });
    },
  );
});

describe("signOutAccount", () => {
  it("rejects a signed-out request", async () => {
    await expect(signOutAccount("any-id")).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it("signs out of another account and keeps the current one", async () => {
    const jar = new CookieJar();
    const first = await signIn(jar, "first");
    const second = await signIn(jar, "second");

    from(jar);
    expect(await signOutAccount(first.sessionId)).toEqual({ ok: true });
    jar.applyActionCookies();

    expect(await activeEmail(jar)).toBe(second.email);
    const rows = await database()
      .select()
      .from(sessionTable)
      .where(eq(sessionTable.id, first.sessionId));
    expect(rows).toEqual([]);
    from(jar);
    expect((await listDeviceAccounts()).map((a) => a.email)).toEqual([
      second.email,
    ]);
  });

  it("signs out of the current account and moves to the other one", async () => {
    const jar = new CookieJar();
    const first = await signIn(jar, "first");
    const second = await signIn(jar, "second");

    from(jar);
    expect(await signOutAccount(second.sessionId)).toEqual({ ok: true });
    jar.applyActionCookies();

    expect(await activeEmail(jar)).toBe(first.email);
  });

  it("cannot sign another browser's account out", async () => {
    const jar = new CookieJar();
    await signIn(jar, "mine");
    const theirs = await signIn(new CookieJar(), "theirs");

    from(jar);
    expect(await signOutAccount(theirs.sessionId)).toMatchObject({
      ok: false,
    });
    const rows = await database()
      .select()
      .from(sessionTable)
      .where(eq(sessionTable.id, theirs.sessionId));
    expect(rows).toHaveLength(1);
  });
});
