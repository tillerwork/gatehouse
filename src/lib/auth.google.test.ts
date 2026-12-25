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
import { session } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { newClientIpHeaders } from "@/lib/test-client-ip";
import { COOKIE_PREFIX } from "@/lib/session-policy";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const baseURL = "http://localhost:3000";
const GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
const GOOGLE_CLIENT_SECRET = "test-google-client-secret";
const GITHUB_CLIENT_ID = "test-github-client-id";
const GITHUB_CLIENT_SECRET = "test-github-client-secret";
const REDIRECT_URI = `${baseURL}/api/auth/callback/google`;

let db: TestDb;

/** Loads `auth.ts` fresh, so it reads the env stubbed for the test. */
async function loadAuth() {
  vi.resetModules();
  const { createAuth } = await import("./auth");
  return createAuth(db);
}

type Auth = Awaited<ReturnType<typeof loadAuth>>;

function stubEnv({
  google,
  github = false,
}: {
  google: boolean;
  github?: boolean;
}) {
  vi.stubEnv("BETTER_AUTH_URL", baseURL);
  vi.stubEnv("BETTER_AUTH_SECRET", "google-test-secret-".padEnd(48, "x"));
  vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");
  vi.stubEnv("GOOGLE_CLIENT_ID", google ? GOOGLE_CLIENT_ID : "");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", google ? GOOGLE_CLIENT_SECRET : "");
  vi.stubEnv("GITHUB_CLIENT_ID", github ? GITHUB_CLIENT_ID : "");
  vi.stubEnv("GITHUB_CLIENT_SECRET", github ? GITHUB_CLIENT_SECRET : "");
}

/**
 * POSTs to the social sign-in endpoint the way the browser client does, each
 * time from a new client IP so the sign-in rate limit stays out of the way.
 */
function signInSocial(auth: Auth, body: Record<string, unknown>) {
  return auth.handler(
    new Request(`${baseURL}/api/auth/sign-in/social`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: baseURL,
        ...newClientIpHeaders(),
      },
      body: JSON.stringify(body),
    }),
  );
}

async function authorizeURL(auth: Auth, body: Record<string, unknown> = {}) {
  const response = await signInSocial(auth, {
    provider: "google",
    callbackURL: "/dashboard",
    ...body,
  });
  expect(response.status).toBe(200);
  const { url } = (await response.json()) as { url: string };
  return { response, url: new URL(url) };
}

function googleCallback(auth: Auth, query: string, cookie?: string) {
  return auth.handler(
    new Request(`${baseURL}/api/auth/callback/google?${query}`, {
      headers: cookie ? { cookie } : {},
    }),
  );
}

// Tests must never reach Google. Every outgoing request fails loudly, and
// `afterEach` checks that none was even attempted.
const fetchSpy = vi.fn(() => {
  throw new Error("Network access is not allowed in tests");
});

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.$client.close();
});

beforeEach(() => {
  vi.stubGlobal("fetch", fetchSpy);
  // Better Auth logs expected failures (unknown provider, bad state) here.
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled();
  fetchSpy.mockClear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Google provider configuration", () => {
  it("is off when the Google credentials are not set", async () => {
    stubEnv({ google: false });
    const auth = await loadAuth();

    const context = await auth.$context;
    const response = await signInSocial(auth, { provider: "google" });

    expect(context.socialProviders.map((p) => p.id)).not.toContain("google");
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      code: "PROVIDER_NOT_FOUND",
    });
  });

  it("stays off when only GitHub is configured", async () => {
    stubEnv({ google: false, github: true });
    const auth = await loadAuth();

    const context = await auth.$context;
    const response = await signInSocial(auth, { provider: "google" });

    expect(context.socialProviders.map((p) => p.id)).toEqual(["github"]);
    expect(response.status).toBe(404);
  });

  it("is on, with the env credentials, when both are set", async () => {
    stubEnv({ google: true });
    const auth = await loadAuth();

    const context = await auth.$context;

    expect(context.socialProviders.map((p) => p.id)).toEqual(["google"]);
    expect(context.options.socialProviders).toEqual({
      google: {
        clientId: GOOGLE_CLIENT_ID,
        clientSecret: GOOGLE_CLIENT_SECRET,
      },
    });
  });

  it("runs next to GitHub when both providers are configured", async () => {
    stubEnv({ google: true, github: true });
    const auth = await loadAuth();

    const context = await auth.$context;

    expect(context.socialProviders.map((p) => p.id).sort()).toEqual([
      "github",
      "google",
    ]);
  });
});

describe("Google sign-in", () => {
  let auth: Auth;

  beforeEach(async () => {
    stubEnv({ google: true });
    auth = await loadAuth();
  });

  it("returns a Google authorize URL with the app's redirect URI", async () => {
    const { response, url } = await authorizeURL(auth);

    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.pathname).toBe("/o/oauth2/v2/auth");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe(GOOGLE_CLIENT_ID);
    expect(url.searchParams.get("redirect_uri")).toBe(REDIRECT_URI);
    expect(response.headers.get("location")).toBe(url.toString());
  });

  it("asks only for the OpenID sign-in scopes", async () => {
    const { url } = await authorizeURL(auth);

    expect(url.searchParams.get("scope")?.split(" ").sort()).toEqual([
      "email",
      "openid",
      "profile",
    ]);
    // No offline access: sign-in does not need a long-lived refresh token.
    expect(url.searchParams.get("access_type")).toBeNull();
  });

  it("includes an unguessable state value and a PKCE challenge", async () => {
    const { url } = await authorizeURL(auth);

    expect(url.searchParams.get("state")).toMatch(/^[\w-]{32,}$/);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toMatch(/^[\w-]{43}$/);
  });

  it("uses a fresh state for every sign-in", async () => {
    const first = await authorizeURL(auth);
    const second = await authorizeURL(auth);

    expect(first.url.searchParams.get("state")).not.toBe(
      second.url.searchParams.get("state"),
    );
  });

  it("binds the state to the browser with an HttpOnly, SameSite=Lax cookie", async () => {
    const { response, url } = await authorizeURL(auth);

    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(
      new RegExp(
        `^${COOKIE_PREFIX}\\.state=${url.searchParams.get("state")}\\.`,
      ),
    );
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");
  });

  it("never puts the client secret in the URL or the response", async () => {
    const { response, url } = await authorizeURL(auth);

    expect(url.toString()).not.toContain(GOOGLE_CLIENT_SECRET);
    expect(response.headers.get("set-cookie")).not.toContain(
      GOOGLE_CLIENT_SECRET,
    );
  });
});

describe("Google callback", () => {
  let auth: Auth;

  beforeEach(async () => {
    stubEnv({ google: true });
    auth = await loadAuth();
  });

  async function sessionCount() {
    return (await db.select().from(session)).length;
  }

  it("rejects a forged state before talking to Google", async () => {
    const before = await sessionCount();

    const response = await googleCallback(auth, "code=attacker&state=forged");

    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.origin).toBe(baseURL);
    expect(location.searchParams.get("error")).toBe("state_mismatch");
    expect(response.headers.get("set-cookie") ?? "").not.toContain(
      "session_token",
    );
    expect(await sessionCount()).toBe(before);
  });

  it("rejects a real state used from a browser without its state cookie (login CSRF)", async () => {
    const { url } = await authorizeURL(auth);
    const state = url.searchParams.get("state");

    const response = await googleCallback(auth, `code=attacker&state=${state}`);

    expect(response.status).toBe(302);
    expect(
      new URL(response.headers.get("location") ?? "").searchParams.get("error"),
    ).toBe("state_mismatch");
    expect(response.headers.get("set-cookie") ?? "").not.toContain(
      "session_token",
    );
  });
});

describe("Google sign-in redirect targets (open redirect)", () => {
  let auth: Auth;

  beforeEach(async () => {
    stubEnv({ google: true });
    auth = await loadAuth();
  });

  it.each(["/dashboard", `${baseURL}/dashboard`])(
    "accepts the same-origin callbackURL %j",
    async (callbackURL) => {
      const response = await signInSocial(auth, {
        provider: "google",
        callbackURL,
      });

      expect(response.status).toBe(200);
    },
  );

  it.each(["https://evil.example/phish", "//evil.example/phish"])(
    "rejects the foreign callbackURL %j with 403",
    async (callbackURL) => {
      const response = await signInSocial(auth, {
        provider: "google",
        callbackURL,
      });

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        code: "INVALID_CALLBACK_URL",
      });
    },
  );
});
