import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { account, session, twoFactor, user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { PASSWORD_REQUIRED_TO_DELETE_ACCOUNT } from "@/lib/delete-account";
import { createMemoryMailer } from "@/lib/mail/memory";
import { authRateLimitRules } from "@/lib/rate-limit";
import {
  SESSION_COOKIE_NAME,
  SESSION_FRESH_AGE_SECONDS,
} from "@/lib/session-policy";
import { nextTestClientIp, newClientIpHeaders } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves account deletion end to end, through real HTTP requests to the
 * auth handler on a PGlite database: who may delete (password, or a fresh
 * session for GitHub/Google-only accounts), what is removed with the user,
 * that the user cannot sign in afterwards, and that nobody else is touched.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "delete-account-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");
const { createTestSession } = await import("@/lib/auth-test-utils");

const PASSWORD = "correct horse battery staple";

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
const mailer = createMemoryMailer();
let emailCounter = 0;

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db, { mailer });
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

/**
 * The cookies a browser would hold: `Set-Cookie` headers are applied in
 * order, and an expired or emptied cookie is dropped.
 */
class CookieJar {
  private readonly cookies = new Map<string, string>();

  constructor(cookieHeader?: string) {
    for (const pair of cookieHeader?.split(";") ?? []) {
      const [name, ...value] = pair.trim().split("=");
      if (name) this.cookies.set(name, value.join("="));
    }
  }

  apply(response: Response) {
    for (const header of response.headers.getSetCookie()) {
      const [pair, ...attributes] = header.split(";").map((p) => p.trim());
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      const expired = attributes.some((a) => /^max-age=0$/i.test(a));
      if (expired || !value) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  has(name: string) {
    return this.cookies.has(name);
  }

  header() {
    return [...this.cookies].map(([n, v]) => `${n}=${v}`).join("; ");
  }
}

type RequestOptions = { jar?: CookieJar; ip?: string; origin?: string };

/** POSTs JSON from the app's own origin, as the browser client does. */
async function post(
  path: string,
  body: unknown,
  { jar, ip = nextTestClientIp(), origin = BASE_URL }: RequestOptions = {},
) {
  const response = await auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        "x-forwarded-for": ip,
        ...(jar ? { cookie: jar.header() } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
  jar?.apply(response);
  return response;
}

/** Asks Better Auth to delete the account signed in with `jar`. */
async function deleteAccount(body: unknown, options: RequestOptions = {}) {
  const response = await post("/delete-user", body, options);
  return { response, body: (await response.json()) as Record<string, unknown> };
}

/** The signed-in user according to the session in `jar`, or `null`. */
async function sessionUser(jar: CookieJar) {
  const response = await auth.handler(
    new Request(`${BASE_URL}/api/auth/get-session`, {
      headers: { cookie: jar.header(), ...newClientIpHeaders() },
    }),
  );
  const body = (await response.json()) as { user: { id: string } } | null;
  return body?.user ?? null;
}

function newEmail(kind: string) {
  emailCounter += 1;
  return `delete-${kind}-${emailCounter}@example.test`;
}

/** A new verified email/password user, signed in on a new browser. */
async function passwordUser() {
  const email = newEmail("password");
  await auth.api.signUpEmail({
    body: { name: "Delete Me", email, password: PASSWORD },
  });
  await db
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.email, email));
  const { jar, response } = await signIn(email);
  expect(response.status).toBe(200);
  const [row] = await db.select().from(user).where(eq(user.email, email));
  return { email, id: row.id, jar };
}

async function signIn(email: string, password = PASSWORD) {
  const jar = new CookieJar();
  const response = await post("/sign-in/email", { email, password }, { jar });
  return { jar, response };
}

/** A user who signs in with GitHub only (no password), signed in now. */
async function oauthOnlyUser() {
  const login = await createTestSession(db, { email: newEmail("oauth") });
  await db.insert(account).values({
    id: crypto.randomUUID(),
    accountId: `github-${login.user.id}`,
    providerId: "github",
    userId: login.user.id,
    accessToken: "gho_test_access_token",
    updatedAt: new Date(),
  });
  return {
    id: login.user.id,
    sessionId: login.session.id,
    jar: new CookieJar(login.headers.get("cookie") ?? ""),
  };
}

/** Every row that belongs to `userId`, by table. */
async function rowsOf(userId: string) {
  const [users, sessions, accounts, twoFactors] = await Promise.all([
    db.select().from(user).where(eq(user.id, userId)),
    db.select().from(session).where(eq(session.userId, userId)),
    db.select().from(account).where(eq(account.userId, userId)),
    db.select().from(twoFactor).where(eq(twoFactor.userId, userId)),
  ]);
  return {
    users: users.length,
    sessions: sessions.length,
    accounts: accounts.length,
    twoFactors: twoFactors.length,
  };
}

const NONE = { users: 0, sessions: 0, accounts: 0, twoFactors: 0 };

describe("deleting an account with a password", () => {
  it("deletes the user with their sessions, accounts and two-factor data", async () => {
    const ada = await passwordUser();
    const { jar: phone } = await signIn(ada.email);
    await db.insert(twoFactor).values({
      id: crypto.randomUUID(),
      secret: "encrypted-secret",
      backupCodes: "encrypted-codes",
      userId: ada.id,
    });
    expect(await rowsOf(ada.id)).toEqual({
      users: 1,
      sessions: 2,
      accounts: 1,
      twoFactors: 1,
    });

    const { response, body } = await deleteAccount(
      { password: PASSWORD },
      { jar: ada.jar },
    );

    expect(response.status).toBe(200);
    expect(body).toEqual({ success: true, message: "User deleted" });
    expect(await rowsOf(ada.id)).toEqual(NONE);
    // The browser's session cookie is cleared, and the other device's
    // session no longer signs anyone in.
    expect(ada.jar.has(SESSION_COOKIE_NAME)).toBe(false);
    expect(await sessionUser(phone)).toBeNull();
  });

  it("leaves the user unable to sign in again", async () => {
    const ada = await passwordUser();
    const oldCookies = ada.jar.header();

    await deleteAccount({ password: PASSWORD }, { jar: ada.jar });

    const { jar, response } = await signIn(ada.email);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: "INVALID_EMAIL_OR_PASSWORD",
    });
    expect(jar.has(SESSION_COOKIE_NAME)).toBe(false);
    // An old copy of the session cookie is worthless too.
    expect(await sessionUser(new CookieJar(oldCookies))).toBeNull();
  });

  it("refuses without the password, even with a fresh session", async () => {
    const ada = await passwordUser();

    for (const body of [{}, { password: "" }]) {
      const result = await deleteAccount(body, { jar: ada.jar });

      expect(result.response.status).toBe(400);
      expect(result.body).toMatchObject({
        code: PASSWORD_REQUIRED_TO_DELETE_ACCOUNT,
      });
    }
    expect(await rowsOf(ada.id)).toMatchObject({ users: 1, accounts: 1 });
    expect((await sessionUser(ada.jar))?.id).toBe(ada.id);
  });

  it("refuses a wrong password", async () => {
    const ada = await passwordUser();

    const { response, body } = await deleteAccount(
      { password: "not my password" },
      { jar: ada.jar },
    );

    expect(response.status).toBe(400);
    expect(body).toMatchObject({ code: "INVALID_PASSWORD" });
    expect(await rowsOf(ada.id)).toMatchObject({ users: 1, accounts: 1 });
    expect((await sessionUser(ada.jar))?.id).toBe(ada.id);
  });

  it("refuses a made-up deletion token in place of the password", async () => {
    const ada = await passwordUser();

    const { response } = await deleteAccount(
      { token: "made-up-token" },
      { jar: ada.jar },
    );

    expect(response.status).toBe(400);
    expect(await rowsOf(ada.id)).toMatchObject({ users: 1 });
  });

  it("only ever deletes the signed-in user", async () => {
    const ada = await passwordUser();
    const grace = await passwordUser();

    await deleteAccount({ password: PASSWORD }, { jar: ada.jar });

    expect(await rowsOf(ada.id)).toEqual(NONE);
    expect(await rowsOf(grace.id)).toMatchObject({
      users: 1,
      sessions: 1,
      accounts: 1,
    });
    expect((await sessionUser(grace.jar))?.id).toBe(grace.id);
    expect((await signIn(grace.email)).response.status).toBe(200);
  });
});

describe("deleting a GitHub/Google-only account", () => {
  it("needs no password while the session is fresh", async () => {
    const lin = await oauthOnlyUser();
    expect(await rowsOf(lin.id)).toMatchObject({ users: 1, accounts: 1 });

    const { response, body } = await deleteAccount({}, { jar: lin.jar });

    expect(response.status).toBe(200);
    expect(body).toEqual({ success: true, message: "User deleted" });
    expect(await rowsOf(lin.id)).toEqual(NONE);
    expect(lin.jar.has(SESSION_COOKIE_NAME)).toBe(false);
  });

  it("asks for a new sign-in once the session is no longer fresh", async () => {
    const lin = await oauthOnlyUser();
    await db
      .update(session)
      .set({
        createdAt: new Date(
          Date.now() - (SESSION_FRESH_AGE_SECONDS + 60) * 1000,
        ),
      })
      .where(eq(session.id, lin.sessionId));

    const { response, body } = await deleteAccount({}, { jar: lin.jar });

    expect(response.status).toBe(400);
    expect(body).toMatchObject({ code: "SESSION_EXPIRED" });
    expect(await rowsOf(lin.id)).toMatchObject({ users: 1, accounts: 1 });
  });

  it("refuses a password, since the account has none", async () => {
    const lin = await oauthOnlyUser();

    const { response, body } = await deleteAccount(
      { password: "guess" },
      { jar: lin.jar },
    );

    expect(response.status).toBe(400);
    expect(body).toMatchObject({ code: "CREDENTIAL_ACCOUNT_NOT_FOUND" });
    expect(await rowsOf(lin.id)).toMatchObject({ users: 1 });
  });
});

describe("requests that may not delete anything", () => {
  it("answers 401 to a signed-out request", async () => {
    const { response } = await deleteAccount({ password: PASSWORD });

    expect(response.status).toBe(401);
  });

  it("answers 401 to a forged session cookie", async () => {
    const ada = await passwordUser();
    const forged = new CookieJar(`${SESSION_COOKIE_NAME}=${ada.id}.forged`);

    const { response } = await deleteAccount(
      { password: PASSWORD },
      { jar: forged },
    );

    expect(response.status).toBe(401);
    expect(await rowsOf(ada.id)).toMatchObject({ users: 1 });
  });

  it("refuses a request from another site", async () => {
    const ada = await passwordUser();

    const { response } = await deleteAccount(
      { password: PASSWORD },
      { jar: ada.jar, origin: "https://evil.example.test" },
    );

    expect(response.status).toBe(403);
    expect(await rowsOf(ada.id)).toMatchObject({ users: 1 });
  });

  it("rate limits password guesses from a stolen session", async () => {
    const ada = await passwordUser();
    const ip = nextTestClientIp();
    const { max } = authRateLimitRules["/delete-user"];

    for (let i = 0; i < max; i++) {
      const { response } = await deleteAccount(
        { password: `guess ${i}` },
        { jar: ada.jar, ip },
      );
      expect(response.status).toBe(400);
    }
    // Even the right password is not checked once the limit is reached.
    const { response } = await deleteAccount(
      { password: PASSWORD },
      { jar: ada.jar, ip },
    );

    expect(response.status).toBe(429);
    expect(await rowsOf(ada.id)).toMatchObject({ users: 1 });
  });
});
