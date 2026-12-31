import { sql } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  authHttp,
  codeSentTo,
  createVerifiedUser,
  linkSentTo,
} from "@/lib/auth-http-test-utils";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import {
  LAST_LOGIN_METHOD_COOKIE_NAME,
  LAST_LOGIN_METHOD_MAX_AGE_SECONDS,
} from "@/lib/last-login-method";
import { createMemoryMailer } from "@/lib/mail/memory";
import { PASSKEY_PATHS } from "@/lib/passkey";
import {
  createTestAuthenticator,
  type AuthenticationOptions,
  type RegistrationOptions,
} from "@/lib/passkey-test-utils";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";
import { nextTestClientIp } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves the "Last used" cookie end to end, through real HTTP requests to the
 * auth handler on a PGlite database: every sign-in method the app offers sets
 * it to that method, a failed or unfinished sign-in does not, it carries the
 * app's cookie settings (only `HttpOnly` is off, so the page can read it) and
 * nothing is written to the database. GitHub and Google are answered by a
 * stubbed `fetch`; email goes to the memory mailer.
 */

const HTTP_URL = "http://localhost:3000";
const HTTPS_URL = "https://app.example.test";
const PASSWORD = "correct horse battery staple";

let db: TestDb;
const mailer = createMemoryMailer();
let counter = 0;

/** Loads `auth.ts` fresh for `baseURL`, since `env` is read at import time. */
async function loadAuth(baseURL: string) {
  vi.unstubAllEnvs();
  vi.stubEnv("BETTER_AUTH_URL", baseURL);
  vi.stubEnv("BETTER_AUTH_SECRET", "last-login-test-secret-".padEnd(48, "x"));
  vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");
  vi.stubEnv("GITHUB_CLIENT_ID", "test-github-client-id");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "test-github-client-secret");
  vi.stubEnv("GOOGLE_CLIENT_ID", "test-google-client-id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-google-client-secret");
  vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", "");
  vi.resetModules();
  const { createAuth } = await import("./auth");
  return { auth: createAuth(db, { mailer }), baseURL };
}

type App = Awaited<ReturnType<typeof loadAuth>>;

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

/** The "Last used" cookie a response sets, if any. */
function lastUsedCookie(response: Response): SetCookie | undefined {
  return parseSetCookies(response).find(
    (cookie) => cookie.name === LAST_LOGIN_METHOD_COOKIE_NAME,
  );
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

  get(name: string) {
    return this.cookies.get(name);
  }

  header() {
    return [...this.cookies].map(([n, v]) => `${n}=${v}`).join("; ");
  }
}

/** Sends a request from the app's own origin, as the browser client does. */
async function send(
  { auth, baseURL }: App,
  method: "GET" | "POST",
  path: string,
  jar: CookieJar,
  body?: unknown,
) {
  const url = path.startsWith("http") ? path : `${baseURL}/api/auth${path}`;
  const response = await auth.handler(
    new Request(url, {
      method,
      headers: {
        origin: baseURL,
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

function newEmail(label = "last") {
  counter += 1;
  return `${label}-${counter}@example.test`;
}

/** A new verified email/password user (not signed in). */
async function createUser(app: App, email = newEmail()) {
  await createVerifiedUser(
    authHttp(() => app.auth, app.baseURL),
    db,
    {
      name: "Last User",
      email,
      password: PASSWORD,
    },
  );
  return { email };
}

/** A new user signed in with their password, and the browser's cookies. */
async function signedInUser(app: App) {
  const { email } = await createUser(app);
  const jar = new CookieJar();
  const response = await send(app, "POST", "/sign-in/email", jar, {
    email,
    password: PASSWORD,
  });
  expect(response.status).toBe(200);
  return { email, jar };
}

function json(data: unknown) {
  return new Response(JSON.stringify(data), {
    headers: { "content-type": "application/json" },
  });
}

/** An unsigned JWT; Better Auth only decodes the ID token from the code exchange. */
function unsignedJwt(claims: Record<string, unknown>) {
  const encode = (part: unknown) =>
    Buffer.from(JSON.stringify(part)).toString("base64url");
  return `${encode({ alg: "RS256", typ: "JWT" })}.${encode(claims)}.signature`;
}

/**
 * Answers the GitHub and Google endpoints the OAuth callbacks call, the way
 * they would, so no request leaves the test.
 */
function stubProviders(profile: { id: number; email: string }) {
  const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.startsWith("https://github.com/login/oauth/access_token")) {
      return json({
        access_token: "gho_stubbed_access_token",
        token_type: "bearer",
        scope: "read:user,user:email",
      });
    }
    if (url === "https://api.github.com/user") {
      return json({
        id: profile.id,
        login: `octo-${profile.id}`,
        name: "Octo Cat",
        email: profile.email,
        avatar_url: "https://avatars.example.test/octo.png",
      });
    }
    if (url === "https://api.github.com/user/emails") {
      return json([{ email: profile.email, primary: true, verified: true }]);
    }
    if (url === "https://oauth2.googleapis.com/token") {
      const now = Math.floor(Date.now() / 1000);
      return json({
        access_token: "ya29.stubbed_access_token",
        token_type: "Bearer",
        expires_in: 3599,
        scope: "openid email profile",
        id_token: unsignedJwt({
          iss: "https://accounts.google.com",
          aud: "test-google-client-id",
          sub: String(profile.id),
          email: profile.email,
          email_verified: true,
          name: "Goo Gle",
          iat: now,
          exp: now + 3600,
        }),
      });
    }
    throw new Error(`unexpected fetch to ${url}`);
  });
  vi.stubGlobal("fetch", fetchStub);
  return fetchStub;
}

/** Starts a social sign-in and comes back to the callback with a code. */
async function socialSignIn(app: App, provider: "github" | "google") {
  const email = newEmail(provider);
  const fetchStub = stubProviders({ id: 7000 + counter, email });
  const jar = new CookieJar();
  const started = await send(app, "POST", "/sign-in/social", jar, {
    provider,
    callbackURL: "/dashboard",
  });
  expect(started.status).toBe(200);
  const { url } = (await started.json()) as { url: string };
  const state = new URL(url).searchParams.get("state");

  const response = await send(
    app,
    "GET",
    `/callback/${provider}?code=stubbed-code&state=${state}`,
    jar,
  );
  return { response, jar, fetchStub };
}

let app: App;

beforeAll(async () => {
  db = await createTestDb();
  app = await loadAuth(HTTP_URL);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

describe("each sign-in method sets the cookie", () => {
  it("email and password: email", async () => {
    const { email } = await createUser(app);

    const response = await send(
      app,
      "POST",
      "/sign-in/email",
      new CookieJar(),
      {
        email,
        password: PASSWORD,
      },
    );

    expect(response.status).toBe(200);
    expect(lastUsedCookie(response)?.value).toBe("email");
  });

  it("username and password: username", async () => {
    const { jar } = await signedInUser(app);
    const username = `lastuser${counter}`;
    const updated = await send(app, "POST", "/update-user", jar, { username });
    expect(updated.status).toBe(200);

    const response = await send(
      app,
      "POST",
      "/sign-in/username",
      new CookieJar(),
      { username, password: PASSWORD },
    );

    expect(response.status).toBe(200);
    expect(lastUsedCookie(response)?.value).toBe("username");
  });

  it("GitHub: github", async () => {
    const { response, jar, fetchStub } = await socialSignIn(app, "github");

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/dashboard");
    expect(fetchStub).toHaveBeenCalled();
    expect(lastUsedCookie(response)?.value).toBe("github");
    expect(jar.get(SESSION_COOKIE_NAME)).toBeTruthy();
  });

  it("Google: google", async () => {
    const { response, jar, fetchStub } = await socialSignIn(app, "google");

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/dashboard");
    expect(fetchStub).toHaveBeenCalled();
    expect(lastUsedCookie(response)?.value).toBe("google");
    expect(jar.get(SESSION_COOKIE_NAME)).toBeTruthy();
  });

  it("sign-in link: magic-link, once the link is opened", async () => {
    const { email } = await createUser(app);
    const jar = new CookieJar();
    const requested = await send(app, "POST", "/sign-in/magic-link", jar, {
      email,
      callbackURL: "/dashboard",
    });
    expect(requested.status).toBe(200);
    expect(lastUsedCookie(requested)).toBeUndefined();

    const response = await send(
      app,
      "GET",
      linkSentTo(mailer, email).toString(),
      jar,
    );

    expect(response.status).toBe(302);
    expect(lastUsedCookie(response)?.value).toBe("magic-link");
  });

  it("emailed code: email-otp, once the code is entered", async () => {
    const { email } = await createUser(app);
    const jar = new CookieJar();
    const requested = await send(
      app,
      "POST",
      "/email-otp/send-verification-otp",
      jar,
      { email, type: "sign-in" },
    );
    expect(requested.status).toBe(200);
    expect(lastUsedCookie(requested)).toBeUndefined();

    const response = await send(app, "POST", "/sign-in/email-otp", jar, {
      email,
      otp: codeSentTo(mailer, email),
    });

    expect(response.status).toBe(200);
    expect(lastUsedCookie(response)?.value).toBe("email-otp");
  });

  it("passkey: passkey", async () => {
    const owner = await signedInUser(app);
    const authenticator = createTestAuthenticator(HTTP_URL);
    const options = await send(
      app,
      "GET",
      `${PASSKEY_PATHS.registerOptions}?name=Laptop`,
      owner.jar,
    );
    const registered = await send(
      app,
      "POST",
      PASSKEY_PATHS.verifyRegistration,
      owner.jar,
      {
        response: authenticator.register(
          (await options.json()) as RegistrationOptions,
        ),
        name: "Laptop",
      },
    );
    expect(registered.status).toBe(200);
    expect(lastUsedCookie(registered)).toBeUndefined();

    const jar = new CookieJar();
    const challenge = await send(
      app,
      "GET",
      PASSKEY_PATHS.authenticateOptions,
      jar,
    );
    const response = await send(
      app,
      "POST",
      PASSKEY_PATHS.verifyAuthentication,
      jar,
      {
        response: authenticator.authenticate(
          (await challenge.json()) as AuthenticationOptions,
        ),
      },
    );

    expect(response.status).toBe(200);
    expect(lastUsedCookie(response)?.value).toBe("passkey");
  });

  it("replaces the previous method with the latest one", async () => {
    const { email } = await createUser(app);
    const jar = new CookieJar();
    await send(app, "POST", "/sign-in/email", jar, {
      email,
      password: PASSWORD,
    });
    expect(jar.get(LAST_LOGIN_METHOD_COOKIE_NAME)).toBe("email");

    await send(app, "POST", "/sign-in/magic-link", jar, {
      email,
      callbackURL: "/dashboard",
    });
    await send(app, "GET", linkSentTo(mailer, email).toString(), jar);

    expect(jar.get(LAST_LOGIN_METHOD_COOKIE_NAME)).toBe("magic-link");
  });
});

describe("no cookie without a sign-in", () => {
  it("is not set for a wrong password", async () => {
    const { email } = await createUser(app);

    const response = await send(
      app,
      "POST",
      "/sign-in/email",
      new CookieJar(),
      {
        email,
        password: "not the password at all",
      },
    );

    expect(response.status).toBe(401);
    expect(lastUsedCookie(response)).toBeUndefined();
  });

  it("is not set for a sign-up that still needs its email verified", async () => {
    const response = await send(
      app,
      "POST",
      "/sign-up/email",
      new CookieJar(),
      {
        name: "New User",
        email: newEmail("signup"),
        password: PASSWORD,
      },
    );

    expect(response.status).toBe(200);
    expect(lastUsedCookie(response)).toBeUndefined();
  });

  it("is not set for a sign-in link that does not work", async () => {
    const response = await send(
      app,
      "GET",
      "/magic-link/verify?token=made-up&callbackURL=/dashboard",
      new CookieJar(),
    );

    expect(response.status).toBe(302);
    expect(lastUsedCookie(response)).toBeUndefined();
  });

  it("is not set for an OAuth callback with a forged state", async () => {
    stubProviders({ id: 1, email: newEmail("forged") });

    const response = await send(
      app,
      "GET",
      "/callback/github?code=stubbed-code&state=forged-state",
      new CookieJar(),
    );

    expect(response.status).toBe(302);
    expect(lastUsedCookie(response)).toBeUndefined();
  });

  it("is not set by a request that keeps the session it had", async () => {
    const { jar } = await signedInUser(app);

    const response = await send(app, "GET", "/get-session", jar);

    expect(response.status).toBe(200);
    expect(lastUsedCookie(response)).toBeUndefined();
  });
});

describe("cookie settings", () => {
  it("over HTTP in development: SameSite=Lax, Path=/, 30 days, readable by the page, not Secure", async () => {
    const { email } = await createUser(app);

    const response = await send(
      app,
      "POST",
      "/sign-in/email",
      new CookieJar(),
      {
        email,
        password: PASSWORD,
      },
    );

    const cookie = lastUsedCookie(response);
    expect(cookie).toBeDefined();
    expect(cookie?.attributes).toContain("samesite=lax");
    expect(cookie?.attributes).toContain("path=/");
    expect(cookie?.attributes).toContain(
      `max-age=${LAST_LOGIN_METHOD_MAX_AGE_SECONDS}`,
    );
    expect(cookie?.attributes).not.toContain("httponly");
    expect(cookie?.attributes).not.toContain("secure");
    // The session cookie itself stays HttpOnly.
    const sessionCookie = parseSetCookies(response).find(
      (c) => c.name === SESSION_COOKIE_NAME,
    );
    expect(sessionCookie?.attributes).toContain("httponly");
  });

  it("over HTTPS: Secure like the session cookie, under the same name", async () => {
    const secureApp = await loadAuth(HTTPS_URL);
    const { email } = await createUser(secureApp);

    const response = await send(
      secureApp,
      "POST",
      "/sign-in/email",
      new CookieJar(),
      { email, password: PASSWORD },
    );

    expect(response.status).toBe(200);
    const cookie = lastUsedCookie(response);
    expect(cookie?.value).toBe("email");
    expect(cookie?.attributes).toContain("secure");
    expect(cookie?.attributes).toContain("samesite=lax");
    expect(cookie?.attributes).toContain("path=/");
    expect(cookie?.attributes).not.toContain("httponly");
    const sessionCookie = parseSetCookies(response).find(
      (c) => c.name === `__Secure-${SESSION_COOKIE_NAME}`,
    );
    expect(sessionCookie?.attributes).toContain("secure");
  });

  it("holds only the method name, never the session token", async () => {
    const { email } = await createUser(app);
    const jar = new CookieJar();

    const response = await send(app, "POST", "/sign-in/email", jar, {
      email,
      password: PASSWORD,
    });

    const token = jar.get(SESSION_COOKIE_NAME) ?? "";
    expect(token).not.toBe("");
    expect(lastUsedCookie(response)?.value).toBe("email");
    expect(lastUsedCookie(response)?.value).not.toContain(token.split(".")[0]);
  });
});

describe("storage", () => {
  it("adds no column to the user table", async () => {
    const { rows } = await db.execute<{ column_name: string }>(
      sql`select column_name from information_schema.columns where table_name = 'user'`,
    );

    const columns = rows.map((row) => row.column_name);
    expect(columns).toContain("email");
    expect(columns).not.toContain("last_login_method");
    expect(columns).not.toContain("lastLoginMethod");
  });
});
