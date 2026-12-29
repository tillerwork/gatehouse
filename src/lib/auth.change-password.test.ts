import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { account, session, user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";
import { passwordPolicy } from "@/lib/password-policy";
import { authRateLimitRules } from "@/lib/rate-limit";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";
import { nextTestClientIp, newClientIpHeaders } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves changing the password end to end, through real HTTP requests to the
 * auth handler on a PGlite database: the right current password changes it
 * (and the old one stops working), a wrong one changes nothing, other
 * sessions end when asked, signed-out requests are refused, and the rate
 * limit caps guessing the current password from a stolen session.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv(
  "BETTER_AUTH_SECRET",
  "change-password-test-secret-".padEnd(48, "x"),
);
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");

const PASSWORD = "correct horse battery staple";
const NEW_PASSWORD = "a brand new passphrase";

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

  get(name: string) {
    return this.cookies.get(name);
  }

  header() {
    return [...this.cookies].map(([n, v]) => `${n}=${v}`).join("; ");
  }
}

type RequestOptions = { jar?: CookieJar; ip?: string };

/** POSTs JSON from the app's own origin, as the browser client does. */
async function post(
  path: string,
  body: unknown,
  { jar, ip = nextTestClientIp() }: RequestOptions = {},
) {
  const response = await auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE_URL,
        "x-forwarded-for": ip,
        ...(jar ? { cookie: jar.header() } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
  jar?.apply(response);
  return response;
}

/** Asks Better Auth to change the password of the user signed in with `jar`. */
async function changePassword(body: unknown, options: RequestOptions = {}) {
  const response = await post("/change-password", body, options);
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

async function signIn(email: string, password = PASSWORD) {
  const jar = new CookieJar();
  const response = await post("/sign-in/email", { email, password }, { jar });
  return { jar, response };
}

/** A new verified email/password user, signed in on a new browser. */
async function passwordUser() {
  emailCounter += 1;
  const email = `change-password-${emailCounter}@example.test`;
  await auth.api.signUpEmail({
    body: { name: "Ada Lovelace", email, password: PASSWORD },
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

/** The stored password hash of `userId`'s email/password account. */
async function passwordHash(userId: string) {
  const [row] = await db
    .select({ password: account.password })
    .from(account)
    .where(
      and(eq(account.userId, userId), eq(account.providerId, "credential")),
    );
  return row?.password ?? null;
}

async function sessionCount(userId: string) {
  const rows = await db
    .select({ id: session.id })
    .from(session)
    .where(eq(session.userId, userId));
  return rows.length;
}

describe("changing the password", () => {
  it("with the right current password, changes it: the old one stops working", async () => {
    const ada = await passwordUser();
    const before = await passwordHash(ada.id);

    const { response, body } = await changePassword(
      { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
      { jar: ada.jar },
    );

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ token: null, user: { id: ada.id } });
    expect(await passwordHash(ada.id)).not.toBe(before);

    const old = await signIn(ada.email, PASSWORD);
    expect(old.response.status).toBe(401);
    expect(await old.response.json()).toMatchObject({
      code: "INVALID_EMAIL_OR_PASSWORD",
    });
    expect(old.jar.get(SESSION_COOKIE_NAME)).toBeUndefined();

    const fresh = await signIn(ada.email, NEW_PASSWORD);
    expect(fresh.response.status).toBe(200);
  });

  it("never stores the new password in plain text", async () => {
    const ada = await passwordUser();

    await changePassword(
      { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
      { jar: ada.jar },
    );

    const hash = await passwordHash(ada.id);
    expect(hash).toBeTruthy();
    expect(hash).not.toContain(NEW_PASSWORD);
  });

  it("refuses a wrong current password and changes nothing", async () => {
    const ada = await passwordUser();
    const before = await passwordHash(ada.id);

    const { response, body } = await changePassword(
      { currentPassword: "not my password", newPassword: NEW_PASSWORD },
      { jar: ada.jar },
    );

    expect(response.status).toBe(400);
    expect(body).toMatchObject({ code: "INVALID_PASSWORD" });
    expect(await passwordHash(ada.id)).toBe(before);
    expect((await signIn(ada.email, PASSWORD)).response.status).toBe(200);
    expect((await signIn(ada.email, NEW_PASSWORD)).response.status).toBe(401);
    // The session that asked is still signed in.
    expect((await sessionUser(ada.jar))?.id).toBe(ada.id);
  });

  it("refuses a new password that breaks the sign-up rules", async () => {
    const ada = await passwordUser();
    const before = await passwordHash(ada.id);

    for (const newPassword of [
      "x".repeat(passwordPolicy.minLength - 1),
      "x".repeat(passwordPolicy.maxLength + 1),
    ]) {
      const { response, body } = await changePassword(
        { currentPassword: PASSWORD, newPassword },
        { jar: ada.jar },
      );

      expect(response.status).toBe(400);
      expect(body.code).toMatch(/^PASSWORD_TOO_(SHORT|LONG)$/);
    }
    expect(await passwordHash(ada.id)).toBe(before);
  });

  it("refuses signed-out requests", async () => {
    const ada = await passwordUser();
    const before = await passwordHash(ada.id);

    const { response } = await changePassword({
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
    });

    expect(response.status).toBe(401);
    expect(await passwordHash(ada.id)).toBe(before);
  });

  it("refuses an account without a password (GitHub/Google only)", async () => {
    const ada = await passwordUser();
    await db
      .delete(account)
      .where(
        and(eq(account.userId, ada.id), eq(account.providerId, "credential")),
      );

    const { response, body } = await changePassword(
      { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
      { jar: ada.jar },
    );

    expect(response.status).toBe(400);
    expect(body).toMatchObject({ code: "CREDENTIAL_ACCOUNT_NOT_FOUND" });
    expect(await passwordHash(ada.id)).toBeNull();
  });
});

describe("signing out other devices", () => {
  it("when asked, ends every other session and keeps this browser signed in", async () => {
    const ada = await passwordUser();
    const { jar: phone } = await signIn(ada.email);
    const { jar: laptop } = await signIn(ada.email);
    const oldCookie = ada.jar.get(SESSION_COOKIE_NAME);
    expect(await sessionCount(ada.id)).toBe(3);

    const { response, body } = await changePassword(
      {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
        revokeOtherSessions: true,
      },
      { jar: ada.jar },
    );

    expect(response.status).toBe(200);
    expect(typeof body.token).toBe("string");
    expect(await sessionUser(phone)).toBeNull();
    expect(await sessionUser(laptop)).toBeNull();
    // This browser got a new session; the old cookie is worthless too.
    expect(ada.jar.get(SESSION_COOKIE_NAME)).not.toBe(oldCookie);
    expect((await sessionUser(ada.jar))?.id).toBe(ada.id);
    expect(
      await sessionUser(new CookieJar(`${SESSION_COOKIE_NAME}=${oldCookie}`)),
    ).toBeNull();
    expect(await sessionCount(ada.id)).toBe(1);
  });

  it("when not asked, leaves other sessions signed in", async () => {
    const ada = await passwordUser();
    const { jar: phone } = await signIn(ada.email);

    const { response } = await changePassword(
      {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
        revokeOtherSessions: false,
      },
      { jar: ada.jar },
    );

    expect(response.status).toBe(200);
    expect((await sessionUser(phone))?.id).toBe(ada.id);
    expect((await sessionUser(ada.jar))?.id).toBe(ada.id);
    expect(await sessionCount(ada.id)).toBe(2);
  });

  it("does not touch anyone else's sessions", async () => {
    const ada = await passwordUser();
    const grace = await passwordUser();

    await changePassword(
      {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
        revokeOtherSessions: true,
      },
      { jar: ada.jar },
    );

    expect((await sessionUser(grace.jar))?.id).toBe(grace.id);
  });

  it("with a wrong current password, signs nobody out", async () => {
    const ada = await passwordUser();
    const { jar: phone } = await signIn(ada.email);

    const { response } = await changePassword(
      {
        currentPassword: "not my password",
        newPassword: NEW_PASSWORD,
        revokeOtherSessions: true,
      },
      { jar: ada.jar },
    );

    expect(response.status).toBe(400);
    expect((await sessionUser(phone))?.id).toBe(ada.id);
    expect(await sessionCount(ada.id)).toBe(2);
  });
});

describe("rate limit", () => {
  it(`allows ${authRateLimitRules["/change-password"].max} tries a minute, then answers 429 without checking the password`, async () => {
    const ada = await passwordUser();
    const before = await passwordHash(ada.id);
    const ip = nextTestClientIp();
    const { max, window } = authRateLimitRules["/change-password"];

    for (let i = 0; i < max; i++) {
      const { response } = await changePassword(
        { currentPassword: `guess ${i}`, newPassword: NEW_PASSWORD },
        { jar: ada.jar, ip },
      );
      expect(response.status, `try ${i + 1} of ${max}`).toBe(400);
    }

    // Even the right password is refused now: the endpoint does not run.
    const { response } = await changePassword(
      { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
      { jar: ada.jar, ip },
    );

    expect(response.status).toBe(429);
    const retryAfter = Number(response.headers.get("x-retry-after"));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(window);
    expect(await passwordHash(ada.id)).toBe(before);
  });
});
