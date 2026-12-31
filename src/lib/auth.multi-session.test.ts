import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { session, user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import {
  LIST_DEVICE_SESSIONS_PATH,
  MAXIMUM_DEVICE_ACCOUNTS,
} from "@/lib/device-accounts";
import { createMemoryMailer } from "@/lib/mail/memory";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";
import { nextTestClientIp } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves several signed-in accounts in one browser (Better Auth's
 * `multiSession` plugin, see `device-accounts.ts`) through real HTTP requests
 * to the auth handler on a PGlite database: two accounts in one cookie jar
 * switch back and forth, a token from another browser cannot be switched to,
 * the limit holds, signing out of one keeps the other, expired sessions and
 * banned accounts cannot be switched to, the list endpoint is closed over
 * HTTP and every cookie keeps `HttpOnly`, `SameSite=Lax` and `Secure`.
 */

const BASE_URL = "https://app.example.test";
const PASSWORD = "correct horse battery staple";
const SECURE_SESSION_COOKIE = `__Secure-${SESSION_COOKIE_NAME}`;
const MULTI_COOKIE_PREFIX = `${SECURE_SESSION_COOKIE}_multi-`;

let db: TestDb;
let auth: Awaited<ReturnType<typeof loadAuth>>;
const mailer = createMemoryMailer();
let counter = 0;

async function loadAuth() {
  vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
  vi.stubEnv(
    "BETTER_AUTH_SECRET",
    "multi-session-test-secret-".padEnd(48, "x"),
  );
  vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");
  vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", "");
  vi.resetModules();
  const { createAuth } = await import("./auth");
  return createAuth(db, { mailer });
}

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

/** The cookies a browser would hold, applied from `Set-Cookie` in order. */
class CookieJar {
  private readonly cookies = new Map<string, string>();

  apply(response: Response) {
    for (const { name, value, attributes } of parseSetCookies(response)) {
      if (attributes.has("max-age=0") || !value) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  names() {
    return [...this.cookies.keys()];
  }

  multiSessionCookies() {
    return this.names().filter((name) => name.startsWith(MULTI_COOKIE_PREFIX));
  }

  header() {
    return [...this.cookies].map(([n, v]) => `${n}=${v}`).join("; ");
  }

  headers() {
    return new Headers({ cookie: this.header() });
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

/** A new verified email/password user (not signed in). */
async function createUser(label = "multi") {
  counter += 1;
  const email = `${label}-${counter}@example.test`;
  await auth.api.signUpEmail({
    body: { name: `User ${counter}`, email, password: PASSWORD },
  });
  await db
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.email, email));
  return email;
}

/** Signs `email` in within `jar` and returns the new session's token. */
async function signIn(jar: CookieJar, email: string): Promise<string> {
  const response = await send("POST", "/sign-in/email", jar, {
    email,
    password: PASSWORD,
  });
  expect(response.status).toBe(200);
  const { token } = (await response.json()) as { token: string };
  return token;
}

/** The email of the account `jar` is signed in as, or null. */
async function activeEmail(jar: CookieJar): Promise<string | null> {
  const found = await auth.api.getSession({ headers: jar.headers() });
  return found?.user.email ?? null;
}

/** The accounts Better Auth lists for `jar` (server side, as the app asks). */
async function deviceEmails(jar: CookieJar): Promise<string[]> {
  const items = await auth.api.listDeviceSessions({ headers: jar.headers() });
  return items.map((item) => item.user.email).sort();
}

async function switchTo(jar: CookieJar, sessionToken: string) {
  return send("POST", "/multi-session/set-active", jar, { sessionToken });
}

async function sessionExists(token: string) {
  const rows = await db.select().from(session).where(eq(session.token, token));
  return rows.length > 0;
}

/** A jar signed in to two new accounts, the second one active. */
async function twoAccounts() {
  const jar = new CookieJar();
  const first = await createUser("first");
  const second = await createUser("second");
  const firstToken = await signIn(jar, first);
  const secondToken = await signIn(jar, second);
  return { jar, first, second, firstToken, secondToken };
}

beforeAll(async () => {
  db = await createTestDb();
  auth = await loadAuth();
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

describe("several accounts in one browser", () => {
  it("keeps both accounts and switches back and forth", async () => {
    const { jar, first, second, firstToken, secondToken } = await twoAccounts();

    expect(await activeEmail(jar)).toBe(second);
    expect(await deviceEmails(jar)).toEqual([first, second].sort());
    expect(jar.multiSessionCookies()).toHaveLength(2);

    const toFirst = await switchTo(jar, firstToken);
    expect(toFirst.status).toBe(200);
    expect(await activeEmail(jar)).toBe(first);

    const toSecond = await switchTo(jar, secondToken);
    expect(toSecond.status).toBe(200);
    expect(await activeEmail(jar)).toBe(second);

    // Switching does not end either session.
    expect(await sessionExists(firstToken)).toBe(true);
    expect(await sessionExists(secondToken)).toBe(true);
  });

  it("signing in to an account again replaces its old session", async () => {
    const { jar, first, second, firstToken } = await twoAccounts();

    const again = await signIn(jar, first);

    expect(await activeEmail(jar)).toBe(first);
    expect(await deviceEmails(jar)).toEqual([first, second].sort());
    expect(jar.multiSessionCookies()).toHaveLength(2);
    expect(await sessionExists(firstToken)).toBe(false);
    expect(await sessionExists(again)).toBe(true);
  });

  it("refuses a session token this browser does not hold", async () => {
    const jar = new CookieJar();
    const mine = await createUser("mine");
    await signIn(jar, mine);

    const elsewhere = new CookieJar();
    const theirToken = await signIn(elsewhere, await createUser("theirs"));

    const response = await switchTo(jar, theirToken);

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: "INVALID_SESSION_TOKEN",
    });
    expect(await activeEmail(jar)).toBe(mine);
    expect(jar.multiSessionCookies()).toHaveLength(1);
  });

  it("refuses a hand-made, unsigned multi-session cookie", async () => {
    const jar = new CookieJar();
    const mine = await createUser("mine");
    await signIn(jar, mine);
    const theirToken = await signIn(
      new CookieJar(),
      await createUser("theirs"),
    );

    const response = await auth.handler(
      new Request(`${BASE_URL}/api/auth/multi-session/set-active`, {
        method: "POST",
        headers: {
          origin: BASE_URL,
          "x-forwarded-for": nextTestClientIp(),
          "content-type": "application/json",
          cookie: `${jar.header()}; ${MULTI_COOKIE_PREFIX}${theirToken.toLowerCase()}=${theirToken}`,
        },
        body: JSON.stringify({ sessionToken: theirToken }),
      }),
    );

    expect(response.status).toBe(401);
    expect(await activeEmail(jar)).toBe(mine);
  });

  it(`keeps at most ${MAXIMUM_DEVICE_ACCOUNTS} accounts`, async () => {
    const jar = new CookieJar();
    const emails: string[] = [];
    for (let i = 0; i <= MAXIMUM_DEVICE_ACCOUNTS; i += 1) {
      const email = await createUser("limit");
      emails.push(email);
      await signIn(jar, email);
    }

    expect(jar.multiSessionCookies()).toHaveLength(MAXIMUM_DEVICE_ACCOUNTS);
    expect(await deviceEmails(jar)).toEqual(
      emails.slice(0, MAXIMUM_DEVICE_ACCOUNTS).sort(),
    );
  });

  it("signing out of one account keeps the other", async () => {
    const { jar, first, second, firstToken } = await twoAccounts();

    const response = await send("POST", "/multi-session/revoke", jar, {
      sessionToken: firstToken,
    });

    expect(response.status).toBe(200);
    expect(await sessionExists(firstToken)).toBe(false);
    expect(await activeEmail(jar)).toBe(second);
    expect(await deviceEmails(jar)).toEqual([second]);
    expect(first).not.toBe(second);
  });

  it("signing out of the active account moves to the other one", async () => {
    const { jar, first, secondToken } = await twoAccounts();

    const response = await send("POST", "/multi-session/revoke", jar, {
      sessionToken: secondToken,
    });

    expect(response.status).toBe(200);
    expect(await sessionExists(secondToken)).toBe(false);
    expect(await activeEmail(jar)).toBe(first);
    expect(await deviceEmails(jar)).toEqual([first]);
  });

  it("cannot sign another browser's account out", async () => {
    const jar = new CookieJar();
    await signIn(jar, await createUser("mine"));
    const theirToken = await signIn(
      new CookieJar(),
      await createUser("theirs"),
    );

    const response = await send("POST", "/multi-session/revoke", jar, {
      sessionToken: theirToken,
    });

    expect(response.status).toBe(401);
    expect(await sessionExists(theirToken)).toBe(true);
  });

  it("signing out signs out of every account in the browser", async () => {
    const { jar, firstToken, secondToken } = await twoAccounts();

    const response = await send("POST", "/sign-out", jar);

    expect(response.status).toBe(200);
    expect(await sessionExists(firstToken)).toBe(false);
    expect(await sessionExists(secondToken)).toBe(false);
    expect(await activeEmail(jar)).toBeNull();
    expect(jar.multiSessionCookies()).toEqual([]);
  });

  it("drops an expired session and refuses to switch to it", async () => {
    const { jar, second, firstToken } = await twoAccounts();
    await db
      .update(session)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(session.token, firstToken));

    expect(await deviceEmails(jar)).toEqual([second]);
    const response = await switchTo(jar, firstToken);
    expect(response.status).toBe(401);
    expect(await activeEmail(jar)).toBe(second);
  });

  it("refuses to switch to a banned account", async () => {
    const { jar, first, second, firstToken } = await twoAccounts();
    await db.update(user).set({ banned: true }).where(eq(user.email, first));

    const response = await switchTo(jar, firstToken);

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "BANNED_USER" });
    expect(await activeEmail(jar)).toBe(second);
  });

  it("lets a lapsed ban switch again", async () => {
    const { jar, first, firstToken } = await twoAccounts();
    await db
      .update(user)
      .set({ banned: true, banExpires: new Date(Date.now() - 1000) })
      .where(eq(user.email, first));

    const response = await switchTo(jar, firstToken);

    expect(response.status).toBe(200);
    expect(await activeEmail(jar)).toBe(first);
  });

  it("adding a two-factor account still waits for its code", async () => {
    const jar = new CookieJar();
    const first = await createUser("first");
    await signIn(jar, first);
    const second = await createUser("two-factor");
    const [secondUser] = await db
      .update(user)
      .set({ twoFactorEnabled: true })
      .where(eq(user.email, second))
      .returning();

    const response = await send("POST", "/sign-in/email", jar, {
      email: second,
      password: PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ twoFactorRedirect: true });
    const secondSessions = await db
      .select()
      .from(session)
      .where(eq(session.userId, secondUser.id));
    expect(secondSessions).toEqual([]);
    expect(await deviceEmails(jar)).toEqual([first]);
    expect(await activeEmail(jar)).not.toBe(second);
  });

  it("closes the list endpoint over HTTP, so tokens never reach the page", async () => {
    const { jar } = await twoAccounts();

    const response = await send("GET", LIST_DEVICE_SESSIONS_PATH, jar);

    expect(response.status).toBe(404);
  });

  it("does not keep a sign-in without remember me for switching", async () => {
    const jar = new CookieJar();
    const first = await createUser("remembered");
    const firstToken = await signIn(jar, first);
    const second = await createUser("not-remembered");

    const response = await send("POST", "/sign-in/email", jar, {
      email: second,
      password: PASSWORD,
      rememberMe: false,
    });

    expect(response.status).toBe(200);
    const { token: secondToken } = (await response.json()) as {
      token: string;
    };
    const secondCookie = parseSetCookies(response).find((cookie) =>
      cookie.name.endsWith(`_multi-${secondToken.toLowerCase()}`),
    );
    // Sent only to expire it, so nothing outlives the browser session.
    expect(secondCookie?.attributes).toContain("max-age=0");
    expect(await activeEmail(jar)).toBe(second);
    expect(await deviceEmails(jar)).toEqual([first]);

    // The remembered account is still there to switch back to.
    expect((await switchTo(jar, firstToken)).status).toBe(200);
    expect(await activeEmail(jar)).toBe(first);
  });

  it("keeps listed accounts when a don't-remember browser switches", async () => {
    const jar = new CookieJar();
    const first = await createUser("first");
    const second = await createUser("second");
    const firstToken = await signIn(jar, first);
    const secondToken = await signIn(jar, second);
    await send("POST", "/sign-in/email", jar, {
      email: await createUser("third"),
      password: PASSWORD,
      rememberMe: false,
    });

    expect((await switchTo(jar, firstToken)).status).toBe(200);
    expect((await switchTo(jar, secondToken)).status).toBe(200);

    expect(await activeEmail(jar)).toBe(second);
    expect(await deviceEmails(jar)).toEqual([first, second].sort());
  });

  it("keeps HttpOnly, SameSite=Lax and Secure on every session cookie", async () => {
    const jar = new CookieJar();
    await signIn(jar, await createUser("cookies"));
    const response = await send("POST", "/sign-in/email", jar, {
      email: await createUser("cookies"),
      password: PASSWORD,
    });

    const sessionCookies = parseSetCookies(response).filter((cookie) =>
      cookie.name.startsWith(SECURE_SESSION_COOKIE),
    );
    expect(sessionCookies.map((cookie) => cookie.name)).toEqual(
      expect.arrayContaining([
        SECURE_SESSION_COOKIE,
        expect.stringMatching(/_multi-/),
      ]),
    );
    for (const cookie of sessionCookies) {
      expect(cookie.attributes, cookie.name).toContain("httponly");
      expect(cookie.attributes, cookie.name).toContain("samesite=lax");
      expect(cookie.attributes, cookie.name).toContain("secure");
      expect(cookie.attributes, cookie.name).toContain("path=/");
    }
  });
});
