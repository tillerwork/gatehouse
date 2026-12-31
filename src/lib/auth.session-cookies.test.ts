import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { session, user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { LAST_LOGIN_METHOD_COOKIE_NAME } from "@/lib/last-login-method";
import { createMemoryMailer } from "@/lib/mail/memory";
import {
  COOKIE_PREFIX,
  SESSION_COOKIE_NAME,
  SESSION_EXPIRES_IN_SECONDS,
  SESSION_FRESH_AGE_SECONDS,
  SESSION_UPDATE_AGE_SECONDS,
} from "@/lib/session-policy";
import { newClientIpHeaders } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves the session and cookie settings from `session-policy.ts` and the
 * trusted-origin check, through real HTTP requests to the auth handler on a
 * PGlite database. Each config is loaded as a fresh `auth` module, because
 * `env` (and therefore the options) is read when the module loads.
 */

const APP = "https://app.example.test";
const ADMIN = "https://admin.example.test";
const EVIL = "https://evil.example.test";
const PASSWORD = "correct horse battery staple";
const SECURE_SESSION_COOKIE = `__Secure-${SESSION_COOKIE_NAME}`;

type Auth = Awaited<ReturnType<typeof loadAuth>>;

let db: TestDb;
const mailer = createMemoryMailer();
let emailCounter = 0;

/**
 * Loads `auth.ts` with the given environment and returns an instance on the
 * shared test database.
 */
async function loadAuth({
  baseURL,
  nodeEnv,
  trustedOrigins,
}: {
  baseURL: string;
  nodeEnv: string;
  trustedOrigins?: string;
}) {
  vi.unstubAllEnvs();
  vi.stubEnv("BETTER_AUTH_URL", baseURL);
  vi.stubEnv("BETTER_AUTH_SECRET", "session-cookie-test-".padEnd(48, "x"));
  vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");
  vi.stubEnv("NODE_ENV", nodeEnv);
  vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", trustedOrigins ?? "");
  vi.resetModules();
  const { createAuth } = await import("./auth");
  const auth = createAuth(db, { mailer });
  return { auth, baseURL };
}

/** One parsed `Set-Cookie` header: name, value and lower-cased attributes. */
type SetCookie = {
  name: string;
  value: string;
  attributes: Map<string, string>;
};

function parseSetCookies(response: Response): SetCookie[] {
  return response.headers.getSetCookie().map((header) => {
    const [pair, ...parts] = header.split(";").map((part) => part.trim());
    const separator = pair.indexOf("=");
    const attributes = new Map<string, string>();
    for (const part of parts) {
      const [key, ...rest] = part.split("=");
      attributes.set(key.toLowerCase(), rest.join("="));
    }
    return {
      name: pair.slice(0, separator),
      value: pair.slice(separator + 1),
      attributes,
    };
  });
}

function findCookie(cookies: SetCookie[], name: string) {
  const cookie = cookies.find((candidate) => candidate.name === name);
  expect(cookie, `Set-Cookie for ${name}`).toBeDefined();
  return cookie!;
}

/** POSTs JSON to an auth endpoint the way a browser on `origin` would. */
function post(
  { auth, baseURL }: Auth,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return auth.handler(
    new Request(`${baseURL}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...newClientIpHeaders(),
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
}

function getSession({ auth, baseURL }: Auth, cookie: string) {
  return auth.handler(
    new Request(`${baseURL}/api/auth/get-session`, {
      headers: { cookie, ...newClientIpHeaders() },
    }),
  );
}

async function errorCode(response: Response) {
  const body = (await response.clone().json()) as { code?: string };
  return body.code;
}

/** Saves a verified email/password user and returns the email. */
async function createVerifiedUser({ auth }: Auth) {
  emailCounter += 1;
  const email = `cookie-${emailCounter}@example.test`;
  await auth.api.signUpEmail({
    body: { name: "Cookie Test", email, password: PASSWORD },
  });
  await db
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.email, email));
  return email;
}

/** Signs in over HTTP from the app's own origin. */
async function signIn(instance: Auth, extraBody: object = {}) {
  const email = await createVerifiedUser(instance);
  const response = await post(
    instance,
    "/sign-in/email",
    { email, password: PASSWORD, ...extraBody },
    { origin: instance.baseURL },
  );
  expect(response.status).toBe(200);
  return { email, response, cookies: parseSetCookies(response) };
}

/** A `cookie` request header carrying the session from a sign-in response. */
function cookieHeader(cookies: SetCookie[], name: string) {
  const cookie = findCookie(cookies, name);
  return `${cookie.name}=${cookie.value}`;
}

function expectHardened(cookie: SetCookie, { secure }: { secure: boolean }) {
  expect(cookie.attributes.has("httponly"), `${cookie.name} HttpOnly`).toBe(
    true,
  );
  expect(cookie.attributes.get("samesite"), `${cookie.name} SameSite`).toBe(
    "Lax",
  );
  expect(cookie.attributes.get("path"), `${cookie.name} Path`).toBe("/");
  expect(cookie.attributes.has("secure"), `${cookie.name} Secure`).toBe(secure);
}

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  mailer.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("cookies in production over HTTPS", () => {
  let instance: Auth;

  beforeAll(async () => {
    instance = await loadAuth({ baseURL: APP, nodeEnv: "production" });
  });

  it("sets a __Secure-, HttpOnly, SameSite=Lax session cookie for 7 days", async () => {
    const { cookies } = await signIn(instance);

    const sessionCookie = findCookie(cookies, SECURE_SESSION_COOKIE);
    expectHardened(sessionCookie, { secure: true });
    expect(sessionCookie.attributes.get("max-age")).toBe(
      String(SESSION_EXPIRES_IN_SECONDS),
    );
    expect(sessionCookie.value).not.toBe("");
  });

  it("never sets the session cookie under a name without __Secure-", async () => {
    const { cookies } = await signIn(instance);

    expect(cookies.map((cookie) => cookie.name)).not.toContain(
      SESSION_COOKIE_NAME,
    );
    expect(cookies.map((cookie) => cookie.name)).not.toContain(
      "better-auth.session_token",
    );
  });

  it("hardens every cookie set on sign-in without remember me", async () => {
    const { cookies } = await signIn(instance, { rememberMe: false });
    const authCookies = cookies.filter(
      (cookie) => cookie.name !== LAST_LOGIN_METHOD_COOKIE_NAME,
    );
    // The account-switcher cookie of this session is only sent to expire it,
    // so nothing outlives the browser session (see `multi-session-plugin.ts`).
    const multiSession = authCookies.filter((cookie) =>
      cookie.name.startsWith(`${SECURE_SESSION_COOKIE}_multi-`),
    );
    expect(multiSession).toHaveLength(1);
    expect(multiSession[0].attributes.get("max-age")).toBe("0");

    expect(
      authCookies
        .filter((cookie) => !multiSession.includes(cookie))
        .map((cookie) => cookie.name)
        .sort(),
    ).toEqual(
      [`__Secure-${COOKIE_PREFIX}.dont_remember`, SECURE_SESSION_COOKIE].sort(),
    );
    for (const cookie of authCookies) expectHardened(cookie, { secure: true });
    // The "Last used" hint is the one cookie the sign-in page reads, so it is
    // not HttpOnly; it holds only the method name and is otherwise hardened
    // like the session cookie (see `last-login-method.ts`).
    const lastUsed = findCookie(cookies, LAST_LOGIN_METHOD_COOKIE_NAME);
    expect(lastUsed.value).toBe("email");
    expect(lastUsed.attributes.has("httponly")).toBe(false);
    expect(lastUsed.attributes.get("samesite")).toBe("Lax");
    expect(lastUsed.attributes.get("path")).toBe("/");
    expect(lastUsed.attributes.has("secure")).toBe(true);
    // Without remember me the session cookie ends with the browser session.
    expect(
      findCookie(cookies, SECURE_SESSION_COOKIE).attributes.has("max-age"),
    ).toBe(false);
  });

  it("hardens the cookies that sign-out clears", async () => {
    const { cookies } = await signIn(instance);
    const cookie = cookieHeader(cookies, SECURE_SESSION_COOKIE);

    const response = await post(
      instance,
      "/sign-out",
      {},
      { origin: APP, cookie },
    );

    expect(response.status).toBe(200);
    const cleared = parseSetCookies(response);
    expect(cleared.length).toBeGreaterThan(0);
    for (const clearedCookie of cleared) {
      expectHardened(clearedCookie, { secure: true });
      expect(clearedCookie.attributes.get("max-age")).toBe("0");
    }
  });

  it("is what Better Auth reports for every auth cookie", async () => {
    const { authCookies } = await instance.auth.$context;

    for (const cookie of Object.values(authCookies)) {
      expect(cookie.name.startsWith(`__Secure-${COOKIE_PREFIX}.`)).toBe(true);
      expect(cookie.attributes).toMatchObject({
        secure: true,
        httpOnly: true,
        sameSite: "lax",
        path: "/",
      });
    }
  });
});

describe("cookies in other configs", () => {
  async function sessionCookieFor(baseURL: string, nodeEnv: string) {
    const { auth } = await loadAuth({ baseURL, nodeEnv });
    return (await auth.$context).authCookies.sessionToken;
  }

  it("are Secure in production even when BETTER_AUTH_URL is plain HTTP", async () => {
    const cookie = await sessionCookieFor(
      "http://app.example.test",
      "production",
    );

    expect(cookie.name).toBe(`__Secure-${SESSION_COOKIE_NAME}`);
    expect(cookie.attributes).toMatchObject({ secure: true, httpOnly: true });
  });

  it("are Secure over HTTPS outside production", async () => {
    const cookie = await sessionCookieFor(APP, "development");

    expect(cookie.name).toBe(`__Secure-${SESSION_COOKIE_NAME}`);
    expect(cookie.attributes.secure).toBe(true);
  });

  it("are not Secure on http://localhost, so local development works", async () => {
    for (const nodeEnv of ["development", "test", "production"]) {
      const cookie = await sessionCookieFor("http://localhost:3000", nodeEnv);

      expect(cookie.name, nodeEnv).toBe(SESSION_COOKIE_NAME);
      expect(cookie.attributes, nodeEnv).toMatchObject({
        secure: false,
        httpOnly: true,
        sameSite: "lax",
        path: "/",
      });
    }
  });

  it("are HttpOnly and SameSite=Lax on sign-in over local HTTP", async () => {
    const instance = await loadAuth({
      baseURL: "http://localhost:3000",
      nodeEnv: "test",
    });

    const { cookies } = await signIn(instance);

    const sessionCookie = findCookie(cookies, SESSION_COOKIE_NAME);
    expectHardened(sessionCookie, { secure: false });
    expect(sessionCookie.attributes.get("max-age")).toBe(
      String(SESSION_EXPIRES_IN_SECONDS),
    );
  });
});

describe("session lifetime", () => {
  let instance: Auth;

  beforeAll(async () => {
    instance = await loadAuth({ baseURL: APP, nodeEnv: "production" });
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date() });
  });

  async function expiresAtOf(email: string) {
    const [row] = await db
      .select({ expiresAt: session.expiresAt })
      .from(session)
      .innerJoin(user, eq(session.userId, user.id))
      .where(eq(user.email, email));
    return row.expiresAt.getTime();
  }

  function advance(seconds: number) {
    vi.setSystemTime(Date.now() + seconds * 1000);
  }

  it("is configured explicitly: 7 days, refreshed daily, fresh for 1 day", async () => {
    const { sessionConfig } = await instance.auth.$context;

    expect(SESSION_EXPIRES_IN_SECONDS).toBe(7 * 24 * 60 * 60);
    expect(SESSION_UPDATE_AGE_SECONDS).toBe(24 * 60 * 60);
    expect(SESSION_FRESH_AGE_SECONDS).toBe(24 * 60 * 60);
    expect(sessionConfig).toMatchObject({
      expiresIn: SESSION_EXPIRES_IN_SECONDS,
      updateAge: SESSION_UPDATE_AGE_SECONDS,
      freshAge: SESSION_FRESH_AGE_SECONDS,
    });
  });

  it("expires 7 days after sign-in", async () => {
    const signedInAt = Date.now();
    const { email } = await signIn(instance);

    const expiresAt = await expiresAtOf(email);
    expect(
      Math.abs(expiresAt - (signedInAt + SESSION_EXPIRES_IN_SECONDS * 1000)),
    ).toBeLessThan(5000);
  });

  it("is not extended when used within a day", async () => {
    const { email, cookies } = await signIn(instance);
    const cookie = cookieHeader(cookies, SECURE_SESSION_COOKIE);
    const before = await expiresAtOf(email);

    advance(SESSION_UPDATE_AGE_SECONDS - 60);
    const response = await getSession(instance, cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).not.toBeNull();
    expect(await expiresAtOf(email)).toBe(before);
    expect(parseSetCookies(response)).toEqual([]);
  });

  it("is extended by 7 days when used after a day, with a hardened cookie", async () => {
    const { email, cookies } = await signIn(instance);
    const cookie = cookieHeader(cookies, SECURE_SESSION_COOKIE);

    advance(SESSION_UPDATE_AGE_SECONDS + 60);
    const usedAt = Date.now();
    const response = await getSession(instance, cookie);

    expect(response.status).toBe(200);
    const expiresAt = await expiresAtOf(email);
    expect(
      Math.abs(expiresAt - (usedAt + SESSION_EXPIRES_IN_SECONDS * 1000)),
    ).toBeLessThan(5000);
    const refreshed = findCookie(
      parseSetCookies(response),
      SECURE_SESSION_COOKIE,
    );
    expectHardened(refreshed, { secure: true });
    expect(refreshed.attributes.get("max-age")).toBe(
      String(SESSION_EXPIRES_IN_SECONDS),
    );
  });

  it("ends after 7 days without use", async () => {
    const { cookies } = await signIn(instance);
    const cookie = cookieHeader(cookies, SECURE_SESSION_COOKIE);

    advance(SESSION_EXPIRES_IN_SECONDS + 60);
    const response = await getSession(instance, cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toBeNull();
  });
});

describe("trusted origins", () => {
  let instance: Auth;

  beforeAll(async () => {
    instance = await loadAuth({
      baseURL: APP,
      nodeEnv: "production",
      trustedOrigins: ` ${ADMIN} , `,
    });
  });

  async function signedInCookie() {
    const { cookies } = await signIn(instance);
    return cookieHeader(cookies, SECURE_SESSION_COOKIE);
  }

  async function stillSignedIn(cookie: string) {
    const response = await getSession(instance, cookie);
    return (await response.json()) !== null;
  }

  it("are the app's own origin plus BETTER_AUTH_TRUSTED_ORIGINS", async () => {
    const context = await instance.auth.$context;

    expect(context.options.trustedOrigins).toEqual([ADMIN]);
    expect(context.trustedOrigins).toContain(APP);
    expect(context.trustedOrigins).toContain(ADMIN);
    expect(context.trustedOrigins).not.toContain(EVIL);
    expect(context.isTrustedOrigin(`${EVIL}/x`)).toBe(false);
  });

  it("reject a cookie-carrying request from an untrusted origin with 403", async () => {
    const cookie = await signedInCookie();

    const response = await post(
      instance,
      "/sign-out",
      {},
      { origin: EVIL, cookie },
    );

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("INVALID_ORIGIN");
    expect(parseSetCookies(response)).toEqual([]);
    expect(await stillSignedIn(cookie)).toBe(true);
  });

  it("reject an untrusted Referer when there is no Origin header", async () => {
    const cookie = await signedInCookie();

    const response = await post(
      instance,
      "/sign-out",
      {},
      { referer: `${EVIL}/page`, cookie },
    );

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("INVALID_ORIGIN");
    expect(await stillSignedIn(cookie)).toBe(true);
  });

  it("reject a cookie-carrying request with no origin at all", async () => {
    const cookie = await signedInCookie();

    const response = await post(instance, "/sign-out", {}, { cookie });

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("MISSING_OR_NULL_ORIGIN");
    expect(await stillSignedIn(cookie)).toBe(true);
  });

  it("reject a look-alike of a trusted origin", async () => {
    const cookie = await signedInCookie();

    for (const origin of [
      "https://admin.example.test.evil.example",
      "http://admin.example.test",
      "https://app.example.test:8443",
    ]) {
      const response = await post(
        instance,
        "/sign-out",
        {},
        { origin, cookie },
      );
      expect(response.status, origin).toBe(403);
    }
    expect(await stillSignedIn(cookie)).toBe(true);
  });

  it("accept the same request from a trusted origin", async () => {
    for (const origin of [APP, ADMIN]) {
      const cookie = await signedInCookie();

      const response = await post(
        instance,
        "/sign-out",
        {},
        { origin, cookie },
      );

      expect(response.status, origin).toBe(200);
      expect(await stillSignedIn(cookie)).toBe(false);
    }
  });

  it("reject a cross-site sign-in from a browser on an untrusted origin", async () => {
    const email = await createVerifiedUser(instance);

    const response = await post(
      instance,
      "/sign-in/email",
      { email, password: PASSWORD },
      {
        origin: EVIL,
        "sec-fetch-site": "cross-site",
        "sec-fetch-mode": "cors",
      },
    );

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("INVALID_ORIGIN");
    expect(parseSetCookies(response)).toEqual([]);
  });

  it("reject a cross-site form post that tries to sign someone in", async () => {
    const email = await createVerifiedUser(instance);

    const response = await post(
      instance,
      "/sign-in/email",
      { email, password: PASSWORD },
      {
        origin: EVIL,
        "sec-fetch-site": "cross-site",
        "sec-fetch-mode": "navigate",
      },
    );

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe(
      "CROSS_SITE_NAVIGATION_LOGIN_BLOCKED",
    );
    expect(parseSetCookies(response)).toEqual([]);
  });

  it("accept a cross-site sign-in from a trusted origin", async () => {
    const email = await createVerifiedUser(instance);

    const response = await post(
      instance,
      "/sign-in/email",
      { email, password: PASSWORD },
      {
        origin: ADMIN,
        "sec-fetch-site": "same-site",
        "sec-fetch-mode": "cors",
      },
    );

    expect(response.status).toBe(200);
    expect(parseSetCookies(response).map((cookie) => cookie.name)).toContain(
      SECURE_SESSION_COOKIE,
    );
  });

  it("reject a callbackURL on an untrusted origin", async () => {
    const email = await createVerifiedUser(instance);

    const response = await post(
      instance,
      "/sign-in/email",
      { email, password: PASSWORD, callbackURL: `${EVIL}/welcome` },
      { origin: APP },
    );

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("INVALID_CALLBACK_URL");
    expect(parseSetCookies(response)).toEqual([]);
  });

  it("accept a callbackURL on a trusted origin", async () => {
    const email = await createVerifiedUser(instance);

    const response = await post(
      instance,
      "/sign-in/email",
      { email, password: PASSWORD, callbackURL: `${ADMIN}/welcome` },
      { origin: APP },
    );

    expect(response.status).toBe(200);
  });
});

describe("without BETTER_AUTH_TRUSTED_ORIGINS", () => {
  let instance: Auth;

  beforeAll(async () => {
    instance = await loadAuth({ baseURL: APP, nodeEnv: "production" });
  });

  it("only the app's own origin is trusted", async () => {
    const context = await instance.auth.$context;

    expect(context.options.trustedOrigins).toEqual([]);
    expect(context.trustedOrigins).toEqual([APP]);
  });

  it("a request from another of your sites is rejected", async () => {
    const { cookies } = await signIn(instance);
    const cookie = cookieHeader(cookies, SECURE_SESSION_COOKIE);

    const response = await post(
      instance,
      "/sign-out",
      {},
      { origin: ADMIN, cookie },
    );

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("INVALID_ORIGIN");
  });
});

describe("invalid BETTER_AUTH_TRUSTED_ORIGINS", () => {
  it("stops the auth module from loading", async () => {
    await expect(
      loadAuth({
        baseURL: APP,
        nodeEnv: "production",
        trustedOrigins: "*.example.test",
      }),
    ).rejects.toThrow("BETTER_AUTH_TRUSTED_ORIGINS");
  });
});
