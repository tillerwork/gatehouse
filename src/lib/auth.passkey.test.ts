import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { passkey, session, user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";
import {
  INVALID_PASSKEY_NAME,
  PASSKEY_NAME_MAX_LENGTH,
  PASSKEY_PATHS,
} from "@/lib/passkey";
import {
  createTestAuthenticator,
  strangerKey,
  TEST_AAGUID,
  type AuthenticationOptions,
  type RegistrationOptions,
  type TestAuthenticator,
} from "@/lib/passkey-test-utils";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";
import { nextTestClientIp } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves passkeys end to end, through real HTTP requests to the auth handler
 * on a PGlite database: adding one, signing in with it, and every check
 * that keeps a passkey from signing in the wrong person. The WebAuthn
 * answers come from a software authenticator (`passkey-test-utils.ts`) with
 * a real key pair, so Better Auth verifies challenges, origins, flags and
 * signatures exactly as it does for a browser.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "passkey-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");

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

const get = (path: string, jar: CookieJar) => send("GET", path, jar);
const post = (path: string, jar: CookieJar, body: unknown) =>
  send("POST", path, jar, body);

/** The signed-in user according to the session in `jar`, or `null`. */
async function sessionUser(jar: CookieJar) {
  const response = await get("/get-session", jar);
  const body = (await response.json()) as { user: { id: string } } | null;
  return body?.user ?? null;
}

/** A new verified email/password user, signed in; returns their cookies. */
async function signedInUser() {
  emailCounter += 1;
  const email = `passkey-${emailCounter}@example.test`;
  await auth.api.signUpEmail({
    body: { name: "Passkey User", email, password: PASSWORD },
  });
  await db
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.email, email));
  const [row] = await db.select().from(user).where(eq(user.email, email));
  const jar = new CookieJar();
  const response = await post("/sign-in/email", jar, {
    email,
    password: PASSWORD,
  });
  expect(response.status).toBe(200);
  return { jar, email, id: row.id };
}

async function registrationOptions(jar: CookieJar, name?: string) {
  const query = name ? `?name=${encodeURIComponent(name)}` : "";
  return get(`${PASSKEY_PATHS.registerOptions}${query}`, jar);
}

/**
 * Runs the whole "Add a passkey" ceremony for the user in `jar` with
 * `authenticator`, and returns the verify-registration response. `fields`
 * are sent with the answer, as the client sends the name.
 */
async function addPasskey(
  jar: CookieJar,
  authenticator: TestAuthenticator,
  fields: Record<string, unknown> = { name: "Work laptop" },
  overrides: Parameters<TestAuthenticator["register"]>[1] = {},
) {
  const options = await registrationOptions(jar, "Work laptop");
  expect(options.status).toBe(200);
  const json = (await options.json()) as RegistrationOptions;
  return post(PASSKEY_PATHS.verifyRegistration, jar, {
    response: authenticator.register(json, overrides),
    ...fields,
  });
}

/**
 * Runs "Sign in with a passkey" in a fresh, signed-out browser and returns
 * its cookies and the verify-authentication response.
 */
async function signInWithPasskey(
  authenticator: TestAuthenticator,
  overrides: Parameters<TestAuthenticator["authenticate"]>[1] = {},
) {
  const jar = new CookieJar();
  const options = await get(PASSKEY_PATHS.authenticateOptions, jar);
  expect(options.status).toBe(200);
  const json = (await options.json()) as AuthenticationOptions;
  const answer = authenticator.authenticate(json, overrides);
  const response = await post(PASSKEY_PATHS.verifyAuthentication, jar, {
    response: answer,
  });
  return { jar, response, answer };
}

/** A user with one passkey on `authenticator`. */
async function userWithPasskey() {
  const owner = await signedInUser();
  const authenticator = createTestAuthenticator(BASE_URL);
  const response = await addPasskey(owner.jar, authenticator);
  expect(response.status).toBe(200);
  const { id } = (await response.json()) as { id: string };
  return { ...owner, authenticator, passkeyId: id };
}

async function passkeysOf(userId: string) {
  return db.select().from(passkey).where(eq(passkey.userId, userId));
}

describe("registration options", () => {
  it("name the relying party after BETTER_AUTH_URL and require user verification", async () => {
    const { jar, email } = await signedInUser();

    const response = await registrationOptions(jar);

    expect(response.status).toBe(200);
    const options = (await response.json()) as {
      rp: { id: string; name: string };
      user: { name: string };
      authenticatorSelection: Record<string, unknown>;
      attestation: string;
    };
    expect(options.rp).toEqual({ id: "localhost", name: "Gatehouse" });
    expect(options.user.name).toBe(email);
    expect(options.authenticatorSelection).toMatchObject({
      residentKey: "preferred",
      userVerification: "required",
    });
    expect(options.attestation).toBe("none");
  });

  it("give the authenticator the account's email, not the passkey's name", async () => {
    const { jar, email } = await signedInUser();

    const response = await registrationOptions(jar, "Work laptop");

    const options = (await response.json()) as { user: { name: string } };
    expect(options.user.name).toBe(email);
  });

  it("tie the challenge to the browser with an HttpOnly cookie", async () => {
    const { jar } = await signedInUser();

    const response = await registrationOptions(jar);

    const cookie = response.headers
      .getSetCookie()
      .find((header) => header.startsWith("gatehouse.better-auth-passkey="));
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it("need a fresh session (signed in within the last day)", async () => {
    const { jar, id } = await signedInUser();
    const longAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await db
      .update(session)
      .set({ createdAt: longAgo })
      .where(eq(session.userId, id));

    const response = await registrationOptions(jar);

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "SESSION_NOT_FRESH" });
  });
});

describe("adding a passkey", () => {
  it("saves the public key with the trimmed name for the signed-in user", async () => {
    const { jar, id } = await signedInUser();
    const authenticator = createTestAuthenticator(BASE_URL);

    const response = await addPasskey(jar, authenticator, {
      name: "  Work laptop  ",
    });

    expect(response.status).toBe(200);
    const [row] = await passkeysOf(id);
    expect(row).toMatchObject({
      name: "Work laptop",
      userId: id,
      credentialID: authenticator.credentials[0].id,
      aaguid: TEST_AAGUID,
      backedUp: true,
      deviceType: "multiDevice",
    });
    expect(row.publicKey.length).toBeGreaterThan(0);
  });

  it("lists the passkey for its owner only", async () => {
    const owner = await userWithPasskey();
    const other = await signedInUser();

    const own = await get(PASSKEY_PATHS.list, owner.jar);
    const others = await get(PASSKEY_PATHS.list, other.jar);

    expect(own.status).toBe(200);
    expect(
      ((await own.json()) as { id: string }[]).map((row) => row.id),
    ).toEqual([owner.passkeyId]);
    expect(await others.json()).toEqual([]);
  });

  it("refuses an answer made for another origin (a phishing page)", async () => {
    const { jar, id } = await signedInUser();

    const response = await addPasskey(
      jar,
      createTestAuthenticator(BASE_URL),
      undefined,
      { origin: "https://gatehouse.example.evil" },
    );

    expect(response.status).toBe(400);
    expect(await passkeysOf(id)).toEqual([]);
  });

  it("refuses an answer signed for another relying party", async () => {
    const { jar, id } = await signedInUser();

    const response = await addPasskey(
      jar,
      createTestAuthenticator(BASE_URL),
      undefined,
      { rpId: "example.test" },
    );

    expect(response.status).toBe(400);
    expect(await passkeysOf(id)).toEqual([]);
  });

  it("refuses an authenticator that did not verify the user", async () => {
    const { jar, id } = await signedInUser();

    const response = await addPasskey(
      jar,
      createTestAuthenticator(BASE_URL),
      undefined,
      { skipUserVerification: true },
    );

    expect(response.status).toBe(400);
    expect(await passkeysOf(id)).toEqual([]);
  });

  it("uses each challenge once", async () => {
    const { jar, id } = await signedInUser();
    const authenticator = createTestAuthenticator(BASE_URL);
    const options = (await (
      await registrationOptions(jar)
    ).json()) as RegistrationOptions;
    const answer = authenticator.register(options);
    const challengeCookie = jar.header();

    const first = await post(PASSKEY_PATHS.verifyRegistration, jar, {
      response: answer,
      name: "First",
    });
    // Replay the same answer with the same challenge cookie.
    const replayJar = new CookieJar();
    const replay = await auth.handler(
      new Request(`${BASE_URL}/api/auth${PASSKEY_PATHS.verifyRegistration}`, {
        method: "POST",
        headers: {
          origin: BASE_URL,
          "content-type": "application/json",
          "x-forwarded-for": nextTestClientIp(),
          cookie: challengeCookie,
        },
        body: JSON.stringify({ response: answer, name: "Again" }),
      }),
    );
    replayJar.apply(replay);

    expect(first.status).toBe(200);
    expect(replay.status).toBe(400);
    expect(await replay.json()).toMatchObject({ code: "CHALLENGE_NOT_FOUND" });
    expect(await passkeysOf(id)).toHaveLength(1);
  });

  it.each([
    ["missing", {}],
    ["empty", { name: "   " }],
    ["too long", { name: "x".repeat(PASSKEY_NAME_MAX_LENGTH + 1) }],
    ["not a string", { name: 42 }],
  ])("refuses a %s name and saves nothing", async (_case, fields) => {
    const { jar, id } = await signedInUser();

    const response = await addPasskey(
      jar,
      createTestAuthenticator(BASE_URL),
      fields,
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: INVALID_PASSKEY_NAME });
    expect(await passkeysOf(id)).toEqual([]);
  });

  it(`accepts a name of exactly ${PASSKEY_NAME_MAX_LENGTH} characters`, async () => {
    const { jar, id } = await signedInUser();
    const name = "x".repeat(PASSKEY_NAME_MAX_LENGTH);

    const response = await addPasskey(jar, createTestAuthenticator(BASE_URL), {
      name,
    });

    expect(response.status).toBe(200);
    expect((await passkeysOf(id))[0].name).toBe(name);
  });
});

describe("signing in with a passkey", () => {
  it("signs the owner in with a session cookie", async () => {
    const owner = await userWithPasskey();

    const { jar, response } = await signInWithPasskey(owner.authenticator);

    expect(response.status).toBe(200);
    expect(jar.has(SESSION_COOKIE_NAME)).toBe(true);
    expect((await sessionUser(jar))?.id).toBe(owner.id);
  });

  it("saves the authenticator's new signature counter", async () => {
    const owner = await userWithPasskey();

    await signInWithPasskey(owner.authenticator);
    await signInWithPasskey(owner.authenticator);

    const [row] = await passkeysOf(owner.id);
    expect(row.counter).toBe(2);
  });

  it("refuses an answer made for another origin (a phishing page)", async () => {
    const owner = await userWithPasskey();

    const { jar, response } = await signInWithPasskey(owner.authenticator, {
      origin: "https://gatehouse.example.evil",
    });

    expect(response.status).toBe(400);
    expect(jar.has(SESSION_COOKIE_NAME)).toBe(false);
  });

  it("refuses an answer signed for another relying party", async () => {
    const owner = await userWithPasskey();

    const { jar, response } = await signInWithPasskey(owner.authenticator, {
      rpId: "example.test",
    });

    expect(response.status).toBe(400);
    expect(jar.has(SESSION_COOKIE_NAME)).toBe(false);
  });

  it("refuses an authenticator that did not verify the user", async () => {
    const owner = await userWithPasskey();

    const { jar, response } = await signInWithPasskey(owner.authenticator, {
      skipUserVerification: true,
    });

    expect(response.status).toBe(400);
    expect(jar.has(SESSION_COOKIE_NAME)).toBe(false);
  });

  it("refuses a signature from a key that is not the passkey's", async () => {
    const owner = await userWithPasskey();

    const { jar, response } = await signInWithPasskey(owner.authenticator, {
      signWith: strangerKey(),
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: "AUTHENTICATION_FAILED",
    });
    expect(jar.has(SESSION_COOKIE_NAME)).toBe(false);
  });

  it("refuses a passkey that is on no account", async () => {
    const stranger = createTestAuthenticator(BASE_URL);
    stranger.register({ challenge: "unused", rp: { name: "Gatehouse" } });

    const { jar, response } = await signInWithPasskey(stranger);

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "PASSKEY_NOT_FOUND" });
    expect(jar.has(SESSION_COOKIE_NAME)).toBe(false);
  });

  it("refuses an answer replayed after it signed in", async () => {
    const owner = await userWithPasskey();
    const first = await signInWithPasskey(owner.authenticator);
    expect(first.response.status).toBe(200);

    // A new challenge cookie, but the old signed answer.
    const jar = new CookieJar();
    await get(PASSKEY_PATHS.authenticateOptions, jar);
    const replay = await post(PASSKEY_PATHS.verifyAuthentication, jar, {
      response: first.answer,
    });

    expect(replay.status).toBe(400);
    expect(jar.has(SESSION_COOKIE_NAME)).toBe(false);
  });

  it("refuses an answer without a challenge cookie", async () => {
    const owner = await userWithPasskey();
    const options = (await (
      await get(PASSKEY_PATHS.authenticateOptions, new CookieJar())
    ).json()) as AuthenticationOptions;
    const jar = new CookieJar();

    const response = await post(PASSKEY_PATHS.verifyAuthentication, jar, {
      response: owner.authenticator.authenticate(options),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "CHALLENGE_NOT_FOUND",
    });
    expect(jar.has(SESSION_COOKIE_NAME)).toBe(false);
  });

  it("does not sign in a banned account", async () => {
    const owner = await userWithPasskey();
    await db.update(user).set({ banned: true }).where(eq(user.id, owner.id));

    const { jar, response } = await signInWithPasskey(owner.authenticator);

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "BANNED_USER" });
    expect(jar.has(SESSION_COOKIE_NAME)).toBe(false);
  });

  it("signs in an account with two-factor authentication, since the device verified the user", async () => {
    const owner = await userWithPasskey();
    await db
      .update(user)
      .set({ twoFactorEnabled: true })
      .where(eq(user.id, owner.id));

    const { jar, response } = await signInWithPasskey(owner.authenticator);

    expect(response.status).toBe(200);
    expect((await sessionUser(jar))?.id).toBe(owner.id);
  });

  it("stops working once the passkey is deleted", async () => {
    const owner = await userWithPasskey();
    const deleted = await post(PASSKEY_PATHS.delete, owner.jar, {
      id: owner.passkeyId,
    });
    expect(deleted.status).toBe(200);

    const { jar, response } = await signInWithPasskey(owner.authenticator);

    expect(response.status).toBe(401);
    expect(jar.has(SESSION_COOKIE_NAME)).toBe(false);
  });
});

describe("managing passkeys", () => {
  it("lets the owner delete their passkey", async () => {
    const owner = await userWithPasskey();

    const response = await post(PASSKEY_PATHS.delete, owner.jar, {
      id: owner.passkeyId,
    });

    expect(response.status).toBe(200);
    expect(await passkeysOf(owner.id)).toEqual([]);
  });

  it("does not let a user delete another user's passkey", async () => {
    const owner = await userWithPasskey();
    const attacker = await signedInUser();

    const response = await post(PASSKEY_PATHS.delete, attacker.jar, {
      id: owner.passkeyId,
    });

    expect(response.status).toBe(401);
    expect(await passkeysOf(owner.id)).toHaveLength(1);
  });

  it("does not let a user rename another user's passkey", async () => {
    const owner = await userWithPasskey();
    const attacker = await signedInUser();

    const response = await post(PASSKEY_PATHS.update, attacker.jar, {
      id: owner.passkeyId,
      name: "Mine now",
    });

    expect(response.status).toBe(401);
    expect((await passkeysOf(owner.id))[0].name).toBe("Work laptop");
  });

  it("holds a new name to the same rules", async () => {
    const owner = await userWithPasskey();

    const response = await post(PASSKEY_PATHS.update, owner.jar, {
      id: owner.passkeyId,
      name: "x".repeat(PASSKEY_NAME_MAX_LENGTH + 1),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: INVALID_PASSKEY_NAME });
    expect((await passkeysOf(owner.id))[0].name).toBe("Work laptop");
  });

  it("removes a user's passkeys with the account", async () => {
    const owner = await userWithPasskey();

    await db.delete(user).where(eq(user.id, owner.id));

    expect(await passkeysOf(owner.id)).toEqual([]);
  });
});

describe("signed-out requests", () => {
  it("cannot ask to add a passkey", async () => {
    const response = await registrationOptions(new CookieJar());

    expect(response.status).toBe(401);
  });

  it("cannot save a passkey", async () => {
    const jar = new CookieJar();

    const response = await post(PASSKEY_PATHS.verifyRegistration, jar, {
      response: createTestAuthenticator(BASE_URL).register({
        challenge: "made-up",
        rp: { name: "Gatehouse" },
      }),
      name: "Work laptop",
    });

    expect(response.status).toBe(401);
  });

  it("cannot list passkeys", async () => {
    const response = await get(PASSKEY_PATHS.list, new CookieJar());

    expect(response.status).toBe(401);
  });

  it("cannot delete or rename a passkey", async () => {
    const owner = await userWithPasskey();

    const deleted = await post(PASSKEY_PATHS.delete, new CookieJar(), {
      id: owner.passkeyId,
    });
    const renamed = await post(PASSKEY_PATHS.update, new CookieJar(), {
      id: owner.passkeyId,
      name: "Mine now",
    });

    expect(deleted.status).toBe(401);
    expect(renamed.status).toBe(401);
    expect(await passkeysOf(owner.id)).toEqual([
      expect.objectContaining({ id: owner.passkeyId, name: "Work laptop" }),
    ]);
  });
});
