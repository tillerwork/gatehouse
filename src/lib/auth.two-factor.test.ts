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
import { session, twoFactor, user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";
import { COOKIE_PREFIX, SESSION_COOKIE_NAME } from "@/lib/session-policy";
import { nextTestClientIp, newClientIpHeaders } from "@/lib/test-client-ip";
import {
  secretFromTotpURI,
  totpCode,
  wrongTotpCode,
} from "@/lib/totp-test-utils";
import {
  BACKUP_CODE_COUNT,
  TWO_FACTOR_CHALLENGE_TTL_SECONDS,
} from "@/lib/two-factor";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves two-factor authentication end to end, through real HTTP requests to
 * the auth handler on a PGlite database: turning it on, the code step at
 * sign-in, backup codes, turning it off and the rate limit. TOTP codes are
 * computed in the test from the secret in the `otpauth://` URI, the same way
 * an authenticator app would.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "two-factor-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");

const PASSWORD = "correct horse battery staple";
const TWO_FACTOR_COOKIE_NAME = `${COOKIE_PREFIX}.two_factor`;

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
const mailer = createMemoryMailer();
let emailCounter = 0;

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db, { mailer });
});

afterEach(() => {
  vi.useRealTimers();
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

/** The signed-in user according to the session in `jar`, or `null`. */
async function sessionUser(jar: CookieJar) {
  const response = await auth.handler(
    new Request(`${BASE_URL}/api/auth/get-session`, {
      headers: { cookie: jar.header(), ...newClientIpHeaders() },
    }),
  );
  const body = (await response.json()) as {
    user: { id: string; twoFactorEnabled?: boolean };
  } | null;
  return body?.user ?? null;
}

/** A new verified email/password user. */
async function createUser() {
  emailCounter += 1;
  const email = `two-factor-${emailCounter}@example.test`;
  await auth.api.signUpEmail({
    body: { name: "Two Factor", email, password: PASSWORD },
  });
  await db
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.email, email));
  const [row] = await db.select().from(user).where(eq(user.email, email));
  return { email, id: row.id };
}

async function signIn(email: string, password = PASSWORD) {
  const jar = new CookieJar();
  const response = await post("/sign-in/email", { email, password }, { jar });
  return { jar, response, body: await response.json() };
}

async function twoFactorRow(userId: string) {
  const [row] = await db
    .select()
    .from(twoFactor)
    .where(eq(twoFactor.userId, userId));
  return row;
}

async function isTwoFactorEnabled(userId: string) {
  const [row] = await db
    .select({ enabled: user.twoFactorEnabled })
    .from(user)
    .where(eq(user.id, userId));
  return row.enabled;
}

async function sessionCount(userId: string) {
  const rows = await db
    .select()
    .from(session)
    .where(eq(session.userId, userId));
  return rows.length;
}

/** Starts setup: returns the TOTP secret and backup codes, 2FA still off. */
async function startSetup(jar: CookieJar) {
  const response = await post(
    "/two-factor/enable",
    { password: PASSWORD },
    { jar },
  );
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    totpURI: string;
    backupCodes: string[];
  };
  return { ...body, secret: secretFromTotpURI(body.totpURI) };
}

/** A user with 2FA fully on, plus their secret and backup codes. */
async function createUserWithTwoFactor() {
  const account = await createUser();
  const { jar } = await signIn(account.email);
  const setup = await startSetup(jar);
  const verified = await post(
    "/two-factor/verify-totp",
    { code: totpCode(setup.secret) },
    { jar },
  );
  expect(verified.status).toBe(200);
  return { ...account, ...setup, jar };
}

describe("turning two-factor authentication on", () => {
  it("needs a signed-in user", async () => {
    const response = await post("/two-factor/enable", { password: PASSWORD });

    expect(response.status).toBe(401);
  });

  it("needs the account password", async () => {
    const { id, email } = await createUser();
    const { jar } = await signIn(email);

    const response = await post(
      "/two-factor/enable",
      { password: "not the password at all" },
      { jar },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_PASSWORD" });
    expect(await twoFactorRow(id)).toBeUndefined();
    expect(await isTwoFactorEnabled(id)).toBe(false);
  });

  it("returns an otpauth URI and backup codes, but stays off until a code is checked", async () => {
    const { id, email } = await createUser();
    const { jar } = await signIn(email);

    const { totpURI, backupCodes } = await startSetup(jar);

    const uri = new URL(totpURI);
    expect(uri.protocol).toBe("otpauth:");
    expect(uri.host).toBe("totp");
    expect(decodeURIComponent(uri.pathname)).toBe(`/Gatehouse:${email}`);
    expect(uri.searchParams.get("issuer")).toBe("Gatehouse");
    expect(uri.searchParams.get("digits")).toBe("6");
    expect(backupCodes).toHaveLength(BACKUP_CODE_COUNT);
    expect(new Set(backupCodes).size).toBe(BACKUP_CODE_COUNT);
    expect(await isTwoFactorEnabled(id)).toBe(false);
    expect((await twoFactorRow(id)).verified).toBe(false);

    // Until setup is finished, the password alone still signs in.
    const again = await signIn(email);
    expect(again.body).not.toHaveProperty("twoFactorRedirect");
    expect(await sessionUser(again.jar)).toMatchObject({ id });
  });

  it("stores the secret and the backup codes encrypted", async () => {
    const { id, email } = await createUser();
    const { jar } = await signIn(email);
    const { totpURI, secret, backupCodes } = await startSetup(jar);

    const row = await twoFactorRow(id);
    const base32Secret = new URL(totpURI).searchParams.get("secret")!;

    expect(row.secret).not.toContain(secret.toString("utf8"));
    expect(row.secret).not.toContain(base32Secret);
    for (const code of backupCodes) {
      expect(row.backupCodes).not.toContain(code);
    }
  });

  it("does not turn on with a wrong code", async () => {
    const { id, email } = await createUser();
    const { jar } = await signIn(email);
    const { secret } = await startSetup(jar);

    const response = await post(
      "/two-factor/verify-totp",
      { code: wrongTotpCode(secret) },
      { jar },
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "INVALID_CODE" });
    expect(await isTwoFactorEnabled(id)).toBe(false);
  });

  it("turns on once a code from the app is checked", async () => {
    const { id, email } = await createUser();
    const { jar } = await signIn(email);
    const { secret } = await startSetup(jar);

    const response = await post(
      "/two-factor/verify-totp",
      { code: totpCode(secret) },
      { jar },
    );

    expect(response.status).toBe(200);
    expect(await isTwoFactorEnabled(id)).toBe(true);
    expect((await twoFactorRow(id)).verified).toBe(true);
    // The session that turned it on stays signed in and sees the change.
    expect(await sessionUser(jar)).toMatchObject({
      id,
      twoFactorEnabled: true,
    });
  });

  it("cannot be started twice once it is on", async () => {
    const { jar } = await createUserWithTwoFactor();

    const response = await post(
      "/two-factor/enable",
      { password: PASSWORD },
      { jar },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "TOTP_ALREADY_ENABLED",
    });
  });
});

describe("signing in with two-factor authentication on", () => {
  it("does not sign in with the password alone", async () => {
    const { id, email } = await createUserWithTwoFactor();
    const sessionsBefore = await sessionCount(id);

    const { jar, response, body } = await signIn(email);

    expect(response.status).toBe(200);
    expect(body).toEqual({
      twoFactorRedirect: true,
      twoFactorMethods: ["totp"],
    });
    expect(jar.has(SESSION_COOKIE_NAME)).toBe(false);
    expect(await sessionUser(jar)).toBeNull();
    expect(await sessionCount(id)).toBe(sessionsBefore);
  });

  it("holds the pending sign-in in a short-lived HttpOnly cookie", async () => {
    const { email } = await createUserWithTwoFactor();

    const { response } = await signIn(email);

    const header = response.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith(`${TWO_FACTOR_COOKIE_NAME}=`));
    expect(header).toBeDefined();
    expect(header).toMatch(/;\s*HttpOnly/i);
    expect(header).toMatch(/;\s*SameSite=Lax/i);
    expect(header).toMatch(
      new RegExp(`;\\s*Max-Age=${TWO_FACTOR_CHALLENGE_TTL_SECONDS}(;|$)`, "i"),
    );
  });

  it("still rejects a wrong password", async () => {
    const { email } = await createUserWithTwoFactor();

    const { jar, response } = await signIn(email, "not the password at all");

    expect(response.status).toBe(401);
    expect(jar.has(TWO_FACTOR_COOKIE_NAME)).toBe(false);
  });

  it("signs in with the password and a code from the app", async () => {
    const { id, email, secret } = await createUserWithTwoFactor();
    const { jar } = await signIn(email);

    const response = await post(
      "/two-factor/verify-totp",
      { code: totpCode(secret) },
      { jar },
    );

    expect(response.status).toBe(200);
    expect(jar.has(SESSION_COOKIE_NAME)).toBe(true);
    expect(jar.has(TWO_FACTOR_COOKIE_NAME)).toBe(false);
    expect(await sessionUser(jar)).toMatchObject({ id });
  });

  it("rejects a wrong code and creates no session", async () => {
    const { id, email, secret } = await createUserWithTwoFactor();
    const { jar } = await signIn(email);
    const sessionsBefore = await sessionCount(id);

    const response = await post(
      "/two-factor/verify-totp",
      { code: wrongTotpCode(secret) },
      { jar },
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "INVALID_CODE" });
    expect(jar.has(SESSION_COOKIE_NAME)).toBe(false);
    expect(await sessionUser(jar)).toBeNull();
    expect(await sessionCount(id)).toBe(sessionsBefore);
  });

  it("does not accept a correct code without the pending sign-in", async () => {
    const { secret } = await createUserWithTwoFactor();
    const stranger = new CookieJar();

    const response = await post(
      "/two-factor/verify-totp",
      { code: totpCode(secret) },
      { jar: stranger },
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: "INVALID_TWO_FACTOR_COOKIE",
    });
    expect(stranger.has(SESSION_COOKIE_NAME)).toBe(false);
  });

  it("ends the pending sign-in after it expires", async () => {
    const { email, secret } = await createUserWithTwoFactor();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date() });
    const { jar } = await signIn(email);

    vi.setSystemTime(
      Date.now() + (TWO_FACTOR_CHALLENGE_TTL_SECONDS + 1) * 1000,
    );
    const response = await post(
      "/two-factor/verify-totp",
      { code: totpCode(secret) },
      { jar },
    );

    expect(response.status).toBe(401);
    expect(await sessionUser(jar)).toBeNull();
  });

  it("ends the pending sign-in after 5 wrong codes", async () => {
    const { email, secret } = await createUserWithTwoFactor();
    const { jar } = await signIn(email);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const wrong = await post(
        "/two-factor/verify-totp",
        { code: wrongTotpCode(secret) },
        { jar },
      );
      expect(wrong.status).toBe(401);
    }
    const right = await post(
      "/two-factor/verify-totp",
      { code: totpCode(secret) },
      { jar },
    );

    expect(right.status).toBe(400);
    expect(await right.json()).toMatchObject({
      code: "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE",
    });
    expect(jar.has(TWO_FACTOR_COOKIE_NAME)).toBe(false);
    expect(await sessionUser(jar)).toBeNull();
  });

  it("is rate limited to 3 code checks per 10 seconds per IP", async () => {
    const { email, secret } = await createUserWithTwoFactor();
    const { jar } = await signIn(email);
    const ip = nextTestClientIp();

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await post(
        "/two-factor/verify-totp",
        { code: wrongTotpCode(secret) },
        { jar, ip },
      );
      expect(response.status).toBe(401);
    }
    const limited = await post(
      "/two-factor/verify-totp",
      { code: totpCode(secret) },
      { jar, ip },
    );

    expect(limited.status).toBe(429);
    expect(jar.has(SESSION_COOKIE_NAME)).toBe(false);
  });
});

describe("backup codes", () => {
  it("sign in once each", async () => {
    const { id, email, backupCodes } = await createUserWithTwoFactor();
    const [code] = backupCodes;

    const first = await signIn(email);
    const used = await post(
      "/two-factor/verify-backup-code",
      { code },
      { jar: first.jar },
    );
    expect(used.status).toBe(200);
    expect(await sessionUser(first.jar)).toMatchObject({ id });

    const second = await signIn(email);
    const reused = await post(
      "/two-factor/verify-backup-code",
      { code },
      { jar: second.jar },
    );
    expect(reused.status).toBe(401);
    expect(await reused.json()).toMatchObject({ code: "INVALID_BACKUP_CODE" });
    expect(await sessionUser(second.jar)).toBeNull();

    // The other codes still work.
    const other = await post(
      "/two-factor/verify-backup-code",
      { code: backupCodes[1] },
      { jar: second.jar },
    );
    expect(other.status).toBe(200);
    expect(await sessionUser(second.jar)).toMatchObject({ id });
  });

  it("reject a made-up code", async () => {
    const { email } = await createUserWithTwoFactor();
    const { jar } = await signIn(email);

    const response = await post(
      "/two-factor/verify-backup-code",
      { code: "aaaaa-bbbbb" },
      { jar },
    );

    expect(response.status).toBe(401);
    expect(await sessionUser(jar)).toBeNull();
  });

  it("can be replaced with new ones, which retires the old ones", async () => {
    const {
      email,
      backupCodes: oldCodes,
      jar,
    } = await createUserWithTwoFactor();

    const response = await post(
      "/two-factor/generate-backup-codes",
      { password: PASSWORD },
      { jar },
    );
    expect(response.status).toBe(200);
    const { backupCodes: newCodes } = (await response.json()) as {
      backupCodes: string[];
    };
    expect(newCodes).toHaveLength(BACKUP_CODE_COUNT);
    expect(newCodes.some((code) => oldCodes.includes(code))).toBe(false);

    const withOld = await signIn(email);
    const old = await post(
      "/two-factor/verify-backup-code",
      { code: oldCodes[0] },
      { jar: withOld.jar },
    );
    expect(old.status).toBe(401);

    const fresh = await post(
      "/two-factor/verify-backup-code",
      { code: newCodes[0] },
      { jar: withOld.jar },
    );
    expect(fresh.status).toBe(200);
  });

  it("are only replaced with the account password", async () => {
    const { jar } = await createUserWithTwoFactor();

    const response = await post(
      "/two-factor/generate-backup-codes",
      { password: "not the password at all" },
      { jar },
    );

    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain("backupCodes");
  });
});

describe("turning two-factor authentication off", () => {
  it("needs the account password", async () => {
    const { id, jar } = await createUserWithTwoFactor();

    const response = await post(
      "/two-factor/disable",
      { password: "not the password at all" },
      { jar },
    );

    expect(response.status).toBe(400);
    expect(await isTwoFactorEnabled(id)).toBe(true);
    expect(await twoFactorRow(id)).toBeDefined();
  });

  it("needs a signed-in user", async () => {
    const response = await post("/two-factor/disable", { password: PASSWORD });

    expect(response.status).toBe(401);
  });

  it("deletes the secret and codes, and the password alone signs in again", async () => {
    const { id, email, jar } = await createUserWithTwoFactor();

    const response = await post(
      "/two-factor/disable",
      { password: PASSWORD },
      { jar },
    );

    expect(response.status).toBe(200);
    expect(await isTwoFactorEnabled(id)).toBe(false);
    expect(await twoFactorRow(id)).toBeUndefined();
    const again = await signIn(email);
    expect(again.body).not.toHaveProperty("twoFactorRedirect");
    expect(await sessionUser(again.jar)).toMatchObject({ id });
  });
});
