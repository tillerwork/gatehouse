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
import { user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";
import { authRateLimitRules } from "@/lib/rate-limit";
import { COOKIE_PREFIX, SESSION_COOKIE_NAME } from "@/lib/session-policy";
import { newClientIpHeaders, nextTestClientIp } from "@/lib/test-client-ip";
import { secretFromTotpURI, totpCode } from "@/lib/totp-test-utils";
import {
  INVALID_USERNAME,
  INVALID_USERNAME_OR_PASSWORD,
  USERNAME_IS_ALREADY_TAKEN,
  USERNAME_MAX_LENGTH,
  USERNAME_NOT_ON_SIGN_UP,
} from "@/lib/username";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves username sign-in end to end, through real HTTP requests to the
 * auth handler on a PGlite database: setting a username (stored lower case,
 * unique, rules and reserved names enforced on the server), signing in with
 * it, the same answer for an unknown username and a wrong password, the
 * rate limit, and the two-factor step.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "username-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");
const { createTestSession } = await import("@/lib/auth-test-utils");

const PASSWORD = "correct horse battery staple";
const TWO_FACTOR_COOKIE_NAME = `${COOKIE_PREFIX}.two_factor`;

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
const mailer = createMemoryMailer();
let counter = 0;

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

type PostOptions = { cookie?: string; ip?: string };

/** POSTs JSON from the app's own origin, as the browser client does. */
async function post(
  path: string,
  body: unknown,
  { cookie, ip = nextTestClientIp() }: PostOptions = {},
) {
  return auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE_URL,
        "x-forwarded-for": ip,
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
}

/** The `name=value` pairs a response sets, without expired cookies. */
function cookiesFrom(response: Response) {
  return response.headers
    .getSetCookie()
    .filter((header) => !/max-age=0/i.test(header))
    .map((header) => header.split(";")[0]);
}

function setsCookie(response: Response, name: string) {
  return cookiesFrom(response).some((pair) => pair.startsWith(`${name}=`));
}

/** A new verified email/password user, signed in by email. */
async function createUser() {
  counter += 1;
  const email = `username-${counter}@example.test`;
  await auth.api.signUpEmail({
    body: { name: "User Name", email, password: PASSWORD },
  });
  await db
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.email, email));
  const response = await post("/sign-in/email", { email, password: PASSWORD });
  expect(response.status).toBe(200);
  const [row] = await db.select().from(user).where(eq(user.email, email));
  return { id: row.id, email, cookie: cookiesFrom(response).join("; ") };
}

async function setUsername(cookie: string, username: unknown) {
  const response = await post("/update-user", { username }, { cookie });
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown> | null,
  };
}

async function usernameOf(id: string) {
  const [row] = await db
    .select({ username: user.username })
    .from(user)
    .where(eq(user.id, id));
  return row.username;
}

/** A fresh username that follows the rules. */
function newUsername() {
  counter += 1;
  return `user_${counter}`;
}

/** A user with a password and a username. */
async function createUserWithUsername() {
  const account = await createUser();
  const username = newUsername();
  expect((await setUsername(account.cookie, username)).status).toBe(200);
  return { ...account, username };
}

async function signInUsername(body: unknown, ip?: string) {
  const response = await post("/sign-in/username", body, { ip });
  return {
    response,
    status: response.status,
    body: (await response.json()) as Record<string, unknown> | null,
  };
}

describe("setting a username", () => {
  it("saves it lower case and trimmed for the signed-in user", async () => {
    const { id, cookie } = await createUser();
    const username = `  Ada.Lovelace_${counter} `;

    const { status } = await setUsername(cookie, username);

    expect(status).toBe(200);
    expect(await usernameOf(id)).toBe(`ada.lovelace_${counter}`);
  });

  it("lets the user change it, and keep their own name", async () => {
    const { id, cookie, username } = await createUserWithUsername();

    expect((await setUsername(cookie, username.toUpperCase())).status).toBe(
      200,
    );
    const next = newUsername();
    expect((await setUsername(cookie, next)).status).toBe(200);
    expect(await usernameOf(id)).toBe(next);
  });

  it("refuses a name someone else has, whatever the case, and saves nothing", async () => {
    const owner = await createUserWithUsername();
    const other = await createUser();

    const { status, body } = await setUsername(
      other.cookie,
      owner.username.toUpperCase(),
    );

    expect(status).toBe(400);
    expect(body).toMatchObject({ code: USERNAME_IS_ALREADY_TAKEN });
    expect(await usernameOf(other.id)).toBeNull();
    expect(await usernameOf(owner.id)).toBe(owner.username);
  });

  it.each([
    ["too short", "ab"],
    ["too long", "a".repeat(USERNAME_MAX_LENGTH + 1)],
    ["with a space", "ada lovelace"],
    ["with a dash", "ada-lovelace"],
    ["with an @", "ada@example"],
    ["starting with a dot", ".ada"],
    ["ending with an underscore", "ada_"],
    ["with two dots in a row", "ada..l"],
    ["with non-ASCII letters", "adé"],
    ["empty", "   "],
  ])("refuses a name %s and saves nothing", async (_case, username) => {
    const { id, cookie } = await createUser();

    const { status, body } = await setUsername(cookie, username);

    expect(status).toBe(400);
    expect(body).toMatchObject({ code: INVALID_USERNAME });
    expect(await usernameOf(id)).toBeNull();
  });

  it.each(["admin", "Support", " ROOT ", "gatehouse"])(
    "refuses the reserved name %j and saves nothing",
    async (username) => {
      const { id, cookie } = await createUser();

      const { status, body } = await setUsername(cookie, username);

      expect(status).toBe(400);
      expect(body).toMatchObject({
        code: INVALID_USERNAME,
        message: expect.stringMatching(/reserved/),
      });
      expect(await usernameOf(id)).toBeNull();
    },
  );

  it.each([123, null, ["ada"], { name: "ada" }])(
    "refuses a username that is not a string (%j)",
    async (username) => {
      const { id, cookie } = await createUser();

      const { status } = await setUsername(cookie, username);

      expect(status).toBe(400);
      expect(await usernameOf(id)).toBeNull();
    },
  );

  it("needs a signed-in user", async () => {
    const { status } = await setUsername("", newUsername());

    expect(status).toBe(401);
  });

  it("is not possible at sign-up, so sign-up cannot test which names are taken", async () => {
    const taken = await createUserWithUsername();
    counter += 1;
    const email = `sign-up-${counter}@example.test`;

    for (const body of [
      { username: taken.username },
      { username: newUsername() },
      { displayUsername: newUsername() },
    ]) {
      const response = await post("/sign-up/email", {
        name: "Sign Up",
        email,
        password: PASSWORD,
        ...body,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code: USERNAME_NOT_ON_SIGN_UP,
      });
    }
    expect(
      await db.select().from(user).where(eq(user.email, email)),
    ).toHaveLength(0);
  });

  it("has no endpoint to check whether a name is free", async () => {
    const { username } = await createUserWithUsername();

    const response = await post("/is-username-available", { username });

    expect(response.status).toBe(404);
  });
});

describe("signing in with a username", () => {
  it("signs in with the username and password, whatever the case", async () => {
    const { id, username } = await createUserWithUsername();

    for (const typed of [username, ` ${username.toUpperCase()} `]) {
      const { response, status, body } = await signInUsername({
        username: typed,
        password: PASSWORD,
      });

      expect(status).toBe(200);
      expect(body).toMatchObject({ user: { id, username } });
      expect(setsCookie(response, SESSION_COOKIE_NAME)).toBe(true);
    }
  });

  it("answers an unknown username, a malformed or reserved one and a wrong password identically", async () => {
    const { username } = await createUserWithUsername();

    const answers = await Promise.all(
      [
        { username, password: "not the password at all" },
        { username: newUsername(), password: PASSWORD },
        { username: "ab", password: PASSWORD },
        { username: "no spaces allowed", password: PASSWORD },
        { username: "admin", password: PASSWORD },
      ].map((body) => signInUsername(body)),
    );

    for (const { response, status, body } of answers) {
      expect(status).toBe(401);
      expect(body).toEqual(answers[0].body);
      expect(setsCookie(response, SESSION_COOKIE_NAME)).toBe(false);
    }
    expect(answers[0].body).toMatchObject({
      code: INVALID_USERNAME_OR_PASSWORD,
    });
  });

  it("gives the same answer for a user without a password (GitHub or Google only)", async () => {
    const login = await createTestSession(db, {
      email: `oauth-${crypto.randomUUID()}@example.test`,
    });
    const username = newUsername();
    await db.update(user).set({ username }).where(eq(user.id, login.user.id));

    const { status, body } = await signInUsername({
      username,
      password: PASSWORD,
    });

    expect(status).toBe(401);
    expect(body).toMatchObject({ code: INVALID_USERNAME_OR_PASSWORD });
  });

  it("needs a verified email, like email sign-in", async () => {
    const { id, username } = await createUserWithUsername();
    await db.update(user).set({ emailVerified: false }).where(eq(user.id, id));

    const { response, status, body } = await signInUsername({
      username,
      password: PASSWORD,
    });

    expect(status).toBe(403);
    expect(body).toMatchObject({ code: "EMAIL_NOT_VERIFIED" });
    expect(setsCookie(response, SESSION_COOKIE_NAME)).toBe(false);
  });

  it("refuses a banned account", async () => {
    const { id, username } = await createUserWithUsername();
    await db.update(user).set({ banned: true }).where(eq(user.id, id));

    const { response, status, body } = await signInUsername({
      username,
      password: PASSWORD,
    });

    expect(status).toBe(403);
    expect(body).toMatchObject({ code: "BANNED_USER" });
    expect(setsCookie(response, SESSION_COOKIE_NAME)).toBe(false);
  });

  it(`answers 429 after ${authRateLimitRules["/sign-in/username"].max} tries a minute from one IP, even with the right password`, async () => {
    const { username } = await createUserWithUsername();
    const ip = nextTestClientIp();
    const { max } = authRateLimitRules["/sign-in/username"];

    for (let i = 0; i < max; i++) {
      const { status } = await signInUsername(
        { username, password: "not the password at all" },
        ip,
      );
      expect(status).toBe(401);
    }
    const blocked = await signInUsername({ username, password: PASSWORD }, ip);

    expect(blocked.status).toBe(429);
    expect(blocked.response.headers.get("x-retry-after")).toBeTruthy();
    expect(setsCookie(blocked.response, SESSION_COOKIE_NAME)).toBe(false);
  });

  it("sends a user with two-factor on to the code step, with no session", async () => {
    const { cookie, username } = await createUserWithUsername();
    const enable = await post(
      "/two-factor/enable",
      { password: PASSWORD },
      {
        cookie,
      },
    );
    expect(enable.status).toBe(200);
    const { totpURI } = (await enable.json()) as { totpURI: string };
    const setupCookie = [cookie, ...cookiesFrom(enable)].join("; ");
    const verified = await post(
      "/two-factor/verify-totp",
      { code: totpCode(secretFromTotpURI(totpURI)) },
      { cookie: setupCookie },
    );
    expect(verified.status).toBe(200);

    const { response, status, body } = await signInUsername({
      username,
      password: PASSWORD,
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({ twoFactorRedirect: true });
    expect(body).not.toHaveProperty("token");
    expect(setsCookie(response, SESSION_COOKIE_NAME)).toBe(false);
    expect(setsCookie(response, TWO_FACTOR_COOKIE_NAME)).toBe(true);

    const session = await auth.handler(
      new Request(`${BASE_URL}/api/auth/get-session`, {
        headers: {
          cookie: cookiesFrom(response).join("; "),
          ...newClientIpHeaders(),
        },
      }),
    );
    expect(await session.json()).toBeNull();
  });
});
