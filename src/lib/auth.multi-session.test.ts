import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { session, user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";
import { MAXIMUM_DEVICE_SESSIONS } from "@/lib/multi-session";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";
import { nextTestClientIp } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves several signed-in accounts in one browser end to end, through real
 * HTTP requests to the auth handler on a PGlite database. Each `CookieJar`
 * is one browser: two accounts in one jar switch back and forth, a session
 * from another jar cannot be switched to, the limit holds, signing out of
 * one account keeps the others, banned accounts and expired sessions drop
 * out, and every multi-session cookie is `HttpOnly` and `SameSite=Lax`.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "multi-session-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");

const PASSWORD = "correct horse battery staple";
const MULTI_COOKIE_PREFIX = `${SESSION_COOKIE_NAME}_multi-`;

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
const mailer = createMemoryMailer();
let counter = 0;

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db, { mailer });
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

/** One parsed `Set-Cookie` header: name, value and lower-cased attributes. */
type SetCookie = { name: string; value: string; attributes: Set<string> };

function parseSetCookies(response: Response): SetCookie[] {
  return response.headers.getSetCookie().map((header) => {
    const [pair, ...parts] = header.split(";").map((part) => part.trim());
    const separator = pair.indexOf("=");
    return {
      name: pair.slice(0, separator),
      value: pair.slice(separator + 1),
      attributes: new Set(parts.map((part) => part.toLowerCase())),
    };
  });
}

/** The cookies one browser holds, applied from `Set-Cookie` in order. */
class CookieJar {
  readonly cookies = new Map<string, string>();

  apply(response: Response) {
    for (const { name, value, attributes } of parseSetCookies(response)) {
      if (attributes.has("max-age=0") || !value) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  multiSessionCookies() {
    return [...this.cookies.keys()].filter((name) =>
      name.startsWith(MULTI_COOKIE_PREFIX),
    );
  }

  header() {
    return [...this.cookies].map(([n, v]) => `${n}=${v}`).join("; ");
  }
}

/** Sends a request from the app's own origin, as the browser client does. */
async function send(
  method: "GET" | "POST",
  path: string,
  jar: CookieJar,
  body?: unknown,
) {
  const response = await auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      method,
      headers: {
        origin: BASE_URL,
        "x-forwarded-for": nextTestClientIp(),
        cookie: jar.header(),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  jar.apply(response);
  return response;
}

type Account = { id: string; email: string; name: string };

/** A new verified email/password user (not signed in). */
async function createUser(label: string): Promise<Account> {
  counter += 1;
  const email = `${label}-${counter}@example.test`;
  const name = `${label} ${counter}`;
  await auth.api.signUpEmail({ body: { name, email, password: PASSWORD } });
  await db
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.email, email));
  const [row] = await db.select().from(user).where(eq(user.email, email));
  return { id: row.id, email, name };
}

/** Signs `account` in in the browser `jar` and returns the new session's token. */
async function signIn(jar: CookieJar, account: Account) {
  const response = await send("POST", "/sign-in/email", jar, {
    email: account.email,
    password: PASSWORD,
  });
  expect(response.status).toBe(200);
  const { token } = (await response.json()) as { token: string };
  return token;
}

async function currentUserId(jar: CookieJar) {
  const response = await send("GET", "/get-session", jar);
  const body = (await response.json()) as { user: { id: string } } | null;
  return body?.user.id ?? null;
}

type DeviceSession = {
  session: { id: string; token: string };
  user: { id: string };
};

async function deviceSessions(jar: CookieJar) {
  const response = await send(
    "GET",
    "/multi-session/list-device-sessions",
    jar,
  );
  expect(response.status).toBe(200);
  return (await response.json()) as DeviceSession[];
}

async function deviceUserIds(jar: CookieJar) {
  return (await deviceSessions(jar)).map((item) => item.user.id).sort();
}

function setActive(jar: CookieJar, sessionToken: string) {
  return send("POST", "/multi-session/set-active", jar, { sessionToken });
}

/** Two accounts signed in, in that order, in one new browser. */
async function browserWithTwoAccounts() {
  const jar = new CookieJar();
  const ada = await createUser("ada");
  const bob = await createUser("bob");
  const adaToken = await signIn(jar, ada);
  const bobToken = await signIn(jar, bob);
  return { jar, ada, bob, adaToken, bobToken };
}

describe("two accounts in one browser", () => {
  it("lists both and keeps the one signed in last active", async () => {
    const { jar, ada, bob } = await browserWithTwoAccounts();

    expect(await currentUserId(jar)).toBe(bob.id);
    expect(await deviceUserIds(jar)).toEqual([ada.id, bob.id].sort());
    expect(jar.multiSessionCookies()).toHaveLength(2);
  });

  it("switches back and forth", async () => {
    const { jar, ada, bob, adaToken, bobToken } =
      await browserWithTwoAccounts();

    const toAda = await setActive(jar, adaToken);
    expect(toAda.status).toBe(200);
    expect(await currentUserId(jar)).toBe(ada.id);

    const toBob = await setActive(jar, bobToken);
    expect(toBob.status).toBe(200);
    expect(await currentUserId(jar)).toBe(bob.id);
  });

  it("keeps one entry per account when the same account signs in again", async () => {
    const { jar, ada, bob } = await browserWithTwoAccounts();

    await signIn(jar, ada);

    expect(await deviceUserIds(jar)).toEqual([ada.id, bob.id].sort());
    expect(jar.multiSessionCookies()).toHaveLength(2);
  });
});

describe("sessions this browser does not hold", () => {
  it("refuses to switch to another browser's session", async () => {
    const { jar, bob } = await browserWithTwoAccounts();
    const other = new CookieJar();
    const eve = await createUser("eve");
    const eveToken = await signIn(other, eve);

    const response = await setActive(jar, eveToken);

    expect(response.status).toBe(401);
    expect(await currentUserId(jar)).toBe(bob.id);
    expect(await deviceUserIds(jar)).not.toContain(eve.id);
  });

  it("refuses a multi-session cookie that Better Auth did not sign", async () => {
    const { jar, bob } = await browserWithTwoAccounts();
    const other = new CookieJar();
    const eve = await createUser("eve");
    const eveToken = await signIn(other, eve);
    jar.cookies.set(
      `${MULTI_COOKIE_PREFIX}${eveToken.toLowerCase()}`,
      eveToken,
    );

    const response = await setActive(jar, eveToken);

    expect(response.status).toBe(401);
    expect(await currentUserId(jar)).toBe(bob.id);
    expect(await deviceUserIds(jar)).not.toContain(eve.id);
  });

  it("does not list a session from a signed-out browser", async () => {
    const response = await send(
      "GET",
      "/multi-session/list-device-sessions",
      new CookieJar(),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });
});

describe("the limit", () => {
  it(`keeps at most ${MAXIMUM_DEVICE_SESSIONS} accounts in one browser`, async () => {
    const jar = new CookieJar();
    const accounts: Account[] = [];
    for (let i = 0; i <= MAXIMUM_DEVICE_SESSIONS; i += 1) {
      accounts.push(await createUser(`many${i}`));
    }

    const tokens: string[] = [];
    for (const account of accounts) tokens.push(await signIn(jar, account));

    expect(jar.multiSessionCookies()).toHaveLength(MAXIMUM_DEVICE_SESSIONS);
    const listed = await deviceUserIds(jar);
    expect(listed).toHaveLength(MAXIMUM_DEVICE_SESSIONS);
    const extra = accounts[MAXIMUM_DEVICE_SESSIONS];
    expect(listed).not.toContain(extra.id);

    // Once the browser switches away, the extra account cannot come back.
    const first = await setActive(jar, tokens[0]);
    expect(first.status).toBe(200);
    const back = await setActive(jar, tokens[MAXIMUM_DEVICE_SESSIONS]);
    expect(back.status).toBe(401);
    expect(await currentUserId(jar)).toBe(accounts[0].id);
  });
});

describe("signing out", () => {
  it("of the current account keeps the other one signed in", async () => {
    const { jar, ada, bobToken } = await browserWithTwoAccounts();

    const response = await send("POST", "/multi-session/revoke", jar, {
      sessionToken: bobToken,
    });

    expect(response.status).toBe(200);
    expect(await currentUserId(jar)).toBe(ada.id);
    expect(await deviceUserIds(jar)).toEqual([ada.id]);
    const left = await db
      .select()
      .from(session)
      .where(eq(session.token, bobToken));
    expect(left).toEqual([]);
  });

  it("of the other account keeps the current one", async () => {
    const { jar, bob, adaToken } = await browserWithTwoAccounts();

    const response = await send("POST", "/multi-session/revoke", jar, {
      sessionToken: adaToken,
    });

    expect(response.status).toBe(200);
    expect(await currentUserId(jar)).toBe(bob.id);
    expect(await deviceUserIds(jar)).toEqual([bob.id]);
  });

  it("of everything ends every session in the browser", async () => {
    const { jar, adaToken, bobToken } = await browserWithTwoAccounts();

    const response = await send("POST", "/sign-out", jar, {});

    expect(response.status).toBe(200);
    expect(await currentUserId(jar)).toBeNull();
    expect(jar.multiSessionCookies()).toEqual([]);
    for (const token of [adaToken, bobToken]) {
      expect(
        await db.select().from(session).where(eq(session.token, token)),
      ).toEqual([]);
    }
  });

  it("refuses to sign another browser's session out", async () => {
    const { jar } = await browserWithTwoAccounts();
    const other = new CookieJar();
    const eve = await createUser("eve");
    const eveToken = await signIn(other, eve);

    const response = await send("POST", "/multi-session/revoke", jar, {
      sessionToken: eveToken,
    });

    expect(response.status).toBe(401);
    expect(await currentUserId(other)).toBe(eve.id);
  });
});

describe("accounts that drop out", () => {
  it("drops a banned account and refuses to switch to it", async () => {
    const { jar, ada, bob, adaToken } = await browserWithTwoAccounts();
    const admin = await createUser("admin");
    await db.update(user).set({ role: "admin" }).where(eq(user.id, admin.id));
    const adminJar = new CookieJar();
    await signIn(adminJar, admin);

    const banned = await send("POST", "/admin/ban-user", adminJar, {
      userId: ada.id,
      banReason: "Spam",
    });
    expect(banned.status).toBe(200);

    expect(await deviceUserIds(jar)).toEqual([bob.id]);
    const response = await setActive(jar, adaToken);
    expect(response.status).toBe(401);
    expect(await currentUserId(jar)).toBe(bob.id);
  });

  it("drops an expired session and refuses to switch to it", async () => {
    const { jar, bob, adaToken } = await browserWithTwoAccounts();
    await db
      .update(session)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(session.token, adaToken));

    expect(await deviceUserIds(jar)).toEqual([bob.id]);
    const response = await setActive(jar, adaToken);
    expect(response.status).toBe(401);
    expect(await currentUserId(jar)).toBe(bob.id);
  });
});

describe("cookies", () => {
  it("are signed, HttpOnly and SameSite=Lax, like the session cookie", async () => {
    const jar = new CookieJar();
    const ada = await createUser("ada");

    const response = await send("POST", "/sign-in/email", jar, {
      email: ada.email,
      password: PASSWORD,
    });

    const multi = parseSetCookies(response).filter((cookie) =>
      cookie.name.startsWith(MULTI_COOKIE_PREFIX),
    );
    expect(multi).toHaveLength(1);
    expect(multi[0].attributes).toContain("httponly");
    expect(multi[0].attributes).toContain("samesite=lax");
    expect(multi[0].attributes).toContain("path=/");
    // A signed value: the token, a dot and the signature.
    expect(decodeURIComponent(multi[0].value)).toMatch(/^[^.]+\..+$/);
  });

  it("keep the session cookie HttpOnly when switching", async () => {
    const { jar, adaToken } = await browserWithTwoAccounts();

    const response = await setActive(jar, adaToken);

    const sessionCookie = parseSetCookies(response).find(
      (cookie) => cookie.name === SESSION_COOKIE_NAME,
    );
    expect(sessionCookie?.attributes).toContain("httponly");
    expect(sessionCookie?.attributes).toContain("samesite=lax");
  });
});
