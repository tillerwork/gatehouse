import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { session as sessionTable, user } from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";
import { ACCOUNT_NOT_AVAILABLE_MESSAGE } from "@/lib/multi-session";
import { nextTestClientIp } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

// `headers()` only works inside a Next.js request; each test sets what the
// incoming request carries. Outside a request `nextCookies` cannot write the
// new session cookie, so these tests check which session Better Auth is
// asked to switch to; `auth.multi-session.test.ts` proves the cookies over
// HTTP.
const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => request.headers,
}));

const testDb = vi.hoisted(() => ({ current: undefined as TestDb | undefined }));

// Back the app's `auth` instance with a PGlite database instead of
// DATABASE_URL.
vi.mock("@/lib/db", async () => {
  const { createTestDb } = await import("@/lib/db/test-utils");
  testDb.current = await createTestDb();
  return { db: testDb.current };
});

vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
vi.stubEnv("BETTER_AUTH_SECRET", "multi-session-helpers-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const {
  listDeviceAccounts,
  signOutDeviceAccount,
  switchDeviceAccount,
  UnauthorizedError,
} = await import("./session");
const { listSignedInAccounts, signOutAccount, switchAccount } =
  await import("@/app/actions/accounts");
const { auth } = await import("./auth");

const BASE_URL = "http://localhost:3000";
const PASSWORD = "correct horse battery staple";
let counter = 0;

function database(): TestDb {
  if (!testDb.current) throw new Error("test database was not created");
  return testDb.current;
}

/** One browser's cookies, applied from `Set-Cookie` in order. */
class CookieJar {
  readonly cookies = new Map<string, string>();

  apply(response: Response) {
    for (const header of response.headers.getSetCookie()) {
      const [pair, ...attributes] = header.split(";").map((p) => p.trim());
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      if (attributes.some((a) => /^max-age=0$/i.test(a)) || !value) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  headers() {
    return new Headers({
      cookie: [...this.cookies].map(([n, v]) => `${n}=${v}`).join("; "),
    });
  }
}

type Person = { id: string; email: string; name: string; token: string };

/** Creates a verified user and signs them in in `jar` over HTTP. */
async function signIn(jar: CookieJar, label: string): Promise<Person> {
  counter += 1;
  const email = `${label}-${counter}@example.test`;
  const name = `${label} ${counter}`;
  await auth.api.signUpEmail({ body: { name, email, password: PASSWORD } });
  await database()
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.email, email));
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
  jar.apply(response);
  const body = (await response.json()) as {
    token: string;
    user: { id: string };
  };
  return { id: body.user.id, email, name, token: body.token };
}

async function sessionIdOf(token: string) {
  const [row] = await database()
    .select()
    .from(sessionTable)
    .where(eq(sessionTable.token, token));
  return row.id;
}

/** A browser with two accounts; the request carries its cookies. */
async function twoAccounts() {
  const jar = new CookieJar();
  const ada = await signIn(jar, "ada");
  const bob = await signIn(jar, "bob");
  request.headers = jar.headers();
  return { jar, ada, bob };
}

beforeEach(() => {
  request.headers = new Headers();
});

afterEach(() => {
  vi.restoreAllMocks();
});

function spyOnSwitch() {
  return vi.spyOn(auth.api, "setActiveSession");
}

function spyOnRevoke() {
  return vi.spyOn(auth.api, "revokeDeviceSession");
}

describe("listDeviceAccounts", () => {
  it("lists this browser's accounts, the current one first, without tokens", async () => {
    const { ada, bob } = await twoAccounts();

    const accounts = await listDeviceAccounts();

    expect(accounts).toEqual([
      {
        sessionId: await sessionIdOf(bob.token),
        name: bob.name,
        email: bob.email,
        image: null,
        current: true,
      },
      {
        sessionId: await sessionIdOf(ada.token),
        name: ada.name,
        email: ada.email,
        image: null,
        current: false,
      },
    ]);
    const serialized = JSON.stringify(accounts);
    expect(serialized).not.toContain(ada.token);
    expect(serialized).not.toContain(bob.token);
  });

  it("throws UnauthorizedError when signed out", async () => {
    await expect(listDeviceAccounts()).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });
});

describe("switchDeviceAccount", () => {
  it("makes another account in this browser the active one", async () => {
    const { ada } = await twoAccounts();
    const setActive = spyOnSwitch();

    const outcome = await switchDeviceAccount(await sessionIdOf(ada.token));

    expect(outcome).toBe("done");
    expect(setActive).toHaveBeenCalledTimes(1);
    expect(setActive.mock.calls[0][0]).toMatchObject({
      body: { sessionToken: ada.token },
    });
    const answer = await setActive.mock.results[0].value;
    expect(answer).toMatchObject({ user: { id: ada.id } });
  });

  it("refuses a session id from another browser and sets no cookie", async () => {
    await twoAccounts();
    const other = new CookieJar();
    const eve = await signIn(other, "eve");
    const setActive = spyOnSwitch();

    const outcome = await switchDeviceAccount(await sessionIdOf(eve.token));

    expect(outcome).toBe("not-found");
    expect(setActive).not.toHaveBeenCalled();
  });

  it("refuses an id that is no session at all", async () => {
    await twoAccounts();
    const setActive = spyOnSwitch();

    expect(await switchDeviceAccount("not-a-session")).toBe("not-found");
    expect(setActive).not.toHaveBeenCalled();
  });

  it("throws UnauthorizedError when signed out", async () => {
    await expect(switchDeviceAccount("anything")).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });
});

describe("signOutDeviceAccount", () => {
  it("ends the other account's session and keeps the current one", async () => {
    const { ada, bob } = await twoAccounts();

    const outcome = await signOutDeviceAccount(await sessionIdOf(ada.token));

    expect(outcome).toBe("done");
    expect(
      await database()
        .select()
        .from(sessionTable)
        .where(eq(sessionTable.token, ada.token)),
    ).toEqual([]);
    expect(
      await database()
        .select()
        .from(sessionTable)
        .where(eq(sessionTable.token, bob.token)),
    ).toHaveLength(1);
  });

  it("never ends another browser's session", async () => {
    await twoAccounts();
    const other = new CookieJar();
    const eve = await signIn(other, "eve");
    const revoke = spyOnRevoke();

    const outcome = await signOutDeviceAccount(await sessionIdOf(eve.token));

    expect(outcome).toBe("not-found");
    expect(revoke).not.toHaveBeenCalled();
    expect(
      await database()
        .select()
        .from(sessionTable)
        .where(eq(sessionTable.token, eve.token)),
    ).toHaveLength(1);
  });
});

describe("account server actions", () => {
  it("refuse a signed-out request", async () => {
    await expect(listSignedInAccounts()).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    await expect(switchAccount("x")).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(signOutAccount("x")).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it.each([undefined, null, 42, "", { id: "x" }])(
    "answer with a message for the input %j",
    async (input) => {
      await twoAccounts();
      const setActive = spyOnSwitch();
      const revoke = spyOnRevoke();

      expect(await switchAccount(input)).toEqual({
        ok: false,
        error: ACCOUNT_NOT_AVAILABLE_MESSAGE,
      });
      expect(await signOutAccount(input)).toEqual({
        ok: false,
        error: ACCOUNT_NOT_AVAILABLE_MESSAGE,
      });
      expect(setActive).not.toHaveBeenCalled();
      expect(revoke).not.toHaveBeenCalled();
    },
  );

  it("switch to an account of this browser", async () => {
    const { ada } = await twoAccounts();

    expect(await switchAccount(await sessionIdOf(ada.token))).toEqual({
      ok: true,
    });
    expect(
      (await listSignedInAccounts()).map((account) => account.email),
    ).toContain(ada.email);
  });
});
