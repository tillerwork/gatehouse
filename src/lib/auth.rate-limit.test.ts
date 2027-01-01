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
import {
  authHttp,
  createVerifiedUser as saveVerifiedUser,
} from "@/lib/auth-http-test-utils";
import { rateLimit } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";
import {
  authRateLimitRules,
  defaultRateLimit,
  rateLimitOptions,
  type RateLimitedPath,
} from "@/lib/rate-limit";
import { nextTestClientIp } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "rate-limit-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { authOptions, createAuth } = await import("./auth");

const PASSWORD = "correct horse battery staple";
// The fake clock starts at the real time, so timers that compare against it
// (session expiry, background work) see sensible durations.
const START = new Date();

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
const http = authHttp(() => auth, BASE_URL);
const mailer = createMemoryMailer();
let emailCounter = 0;

function newEmail() {
  emailCounter += 1;
  return `limit-${emailCounter}@example.test`;
}

/** A body each limited endpoint accepts, so allowed requests really run. */
function bodyFor(path: RateLimitedPath, email = newEmail()) {
  switch (path) {
    case "/sign-in/email":
      return { email, password: PASSWORD };
    case "/sign-in/username":
      // Unknown username: counted, then answered 401, so nobody signs in.
      return { username: `limit_${emailCounter}`, password: PASSWORD };
    case "/sign-up/email":
      return { name: "Rate Limit", email, password: PASSWORD };
    case "/request-password-reset":
      return { email, redirectTo: "/reset-password" };
    case "/send-verification-email":
      return { email };
    case "/sign-in/magic-link":
      // Unknown address: answered 200 like any other, and nothing is sent.
      return { email, callbackURL: "/dashboard" };
    case "/email-otp/send-verification-otp":
      // Unknown address: answered 200 like any other, and nothing is sent.
      return { email, type: "sign-in" };
    case "/sign-in/email-otp":
      // No code was asked for: counted, then answered 400, so nobody signs in.
      return { email, otp: "000000" };
    case "/change-email":
      // Signed out: counted, then answered 401, so no email goes out.
      return { newEmail: email };
    case "/delete-user":
      // Signed out, so each request is answered 401 after it is counted.
      return { password: PASSWORD };
    case "/change-password":
      // Signed out too: counted, then answered 401, so no password is checked.
      return { currentPassword: PASSWORD, newPassword: `${PASSWORD}!` };
    case "/passkey/verify-authentication":
      // No challenge cookie: counted, then answered 400, so nobody signs in.
      return { response: { id: "unknown", response: {} } };
    case "/organization/invite-member":
      // Signed out too: counted, then answered 401, so no email goes out.
      return { email, role: "member", organizationId: "org-1" };
    case "/device/code":
      // An allowed client: each answer is a new code nobody will approve.
      return { client_id: "gatehouse-cli" };
    case "/device/token":
      // An unknown device code: counted, then answered 400 invalid_grant.
      return {
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        device_code: "unknown",
        client_id: "gatehouse-cli",
      };
  }
}

/** POSTs JSON to an auth endpoint from `ip`, the way the browser client does. */
function post(
  path: string,
  body: unknown,
  ip: string,
  instance: ReturnType<typeof createAuth> = auth,
) {
  return authHttp(() => instance, BASE_URL).post(path, body, { ip });
}

function getSession(ip: string) {
  return http.get("/get-session", { ip });
}

/** Sends `count` allowed requests from `ip` and checks none was limited. */
async function useUpLimit(path: RateLimitedPath, ip: string, count?: number) {
  const { max } = authRateLimitRules[path];
  for (let i = 0; i < (count ?? max); i++) {
    const response = await post(path, bodyFor(path), ip);
    expect(response.status, `request ${i + 1} of ${max}`).not.toBe(429);
  }
}

/** Saves a verified email/password user (sign-up has its own tests). */
async function createVerifiedUser(email: string) {
  await saveVerifiedUser(http, db, {
    name: "Rate Limit",
    email,
    password: PASSWORD,
  });
}

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db, { mailer });
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  // Only Date is faked: the limiter reads Date.now(), timers keep working.
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  mailer.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("rate limit settings", () => {
  it("are on in every environment and stored in the database", () => {
    const { rateLimit: options } = authOptions(db);

    expect(options).toBe(rateLimitOptions);
    expect(options.enabled).toBe(true);
    expect(options.storage).toBe("database");
    expect(options.window).toBe(defaultRateLimit.window);
    expect(options.max).toBe(defaultRateLimit.max);
  });

  it("are on in the running instance too", async () => {
    const context = await auth.$context;

    expect(context.rateLimit.enabled).toBe(true);
    expect(context.rateLimit.storage).toBe("database");
  });

  it("have stricter rules for email and username sign-in, sign-in links and codes, sign-up, reset, verification, email and password changes, account deletion, invitations, passkey sign-in and device codes", () => {
    expect(Object.keys(authRateLimitRules).sort()).toEqual([
      "/change-email",
      "/change-password",
      "/delete-user",
      "/device/code",
      "/device/token",
      "/email-otp/send-verification-otp",
      "/organization/invite-member",
      "/passkey/verify-authentication",
      "/request-password-reset",
      "/send-verification-email",
      "/sign-in/email",
      "/sign-in/email-otp",
      "/sign-in/magic-link",
      "/sign-in/username",
      "/sign-up/email",
    ]);

    const defaultPerSecond = defaultRateLimit.max / defaultRateLimit.window;
    for (const rule of Object.values(authRateLimitRules)) {
      expect(rule.max).toBeLessThan(defaultRateLimit.max);
      expect(rule.max / rule.window).toBeLessThan(defaultPerSecond);
    }
  });
});

describe.each(Object.keys(authRateLimitRules) as RateLimitedPath[])(
  "POST %s",
  (path) => {
    const { window, max } = authRateLimitRules[path];

    it(`allows ${max} requests, then answers 429 with X-Retry-After`, async () => {
      const ip = nextTestClientIp();
      await useUpLimit(path, ip);

      const response = await post(path, bodyFor(path), ip);

      expect(response.status).toBe(429);
      expect(await response.json()).toEqual({
        message: "Too many requests. Please try again later.",
      });
      const retryAfter = Number(response.headers.get("x-retry-after"));
      expect(retryAfter).toBeGreaterThan(0);
      expect(retryAfter).toBeLessThanOrEqual(window);
    });

    it("keeps answering 429 until the window has passed", async () => {
      const ip = nextTestClientIp();
      await useUpLimit(path, ip);

      vi.setSystemTime(START.getTime() + (window - 1) * 1000);
      expect((await post(path, bodyFor(path), ip)).status).toBe(429);

      vi.setSystemTime(START.getTime() + window * 1000);
      const response = await post(path, bodyFor(path), ip);

      expect(response.status).not.toBe(429);
    });

    it("counts each client IP separately", async () => {
      const blocked = nextTestClientIp();
      await useUpLimit(path, blocked);
      expect((await post(path, bodyFor(path), blocked)).status).toBe(429);

      const other = await post(path, bodyFor(path), nextTestClientIp());

      expect(other.status).not.toBe(429);
    });
  },
);

describe("when a limit is reached", () => {
  it("does not run the endpoint: no more reset emails go out", async () => {
    const email = newEmail();
    await createVerifiedUser(email);
    mailer.clear();
    const ip = nextTestClientIp();
    const { max } = authRateLimitRules["/request-password-reset"];

    for (let i = 0; i < max; i++) {
      const ok = await post(
        "/request-password-reset",
        bodyFor("/request-password-reset", email),
        ip,
      );
      expect(ok.status).toBe(200);
    }
    expect(mailer.messages).toHaveLength(max);

    const blocked = await post(
      "/request-password-reset",
      bodyFor("/request-password-reset", email),
      ip,
    );

    expect(blocked.status).toBe(429);
    expect(mailer.messages).toHaveLength(max);
  });

  it("does not run the endpoint: no more verification emails go out", async () => {
    const email = newEmail();
    await auth.api.signUpEmail({
      body: { name: "Rate Limit", email, password: PASSWORD },
    });
    mailer.clear();
    const ip = nextTestClientIp();
    const { max } = authRateLimitRules["/send-verification-email"];

    for (let i = 0; i < max; i++) {
      const ok = await post("/send-verification-email", { email }, ip);
      expect(ok.status).toBe(200);
    }
    expect(mailer.messages).toHaveLength(max);

    const blocked = await post("/send-verification-email", { email }, ip);

    expect(blocked.status).toBe(429);
    expect(mailer.messages).toHaveLength(max);
  });

  it("blocks the right password too, so guessing cannot continue", async () => {
    const email = newEmail();
    await createVerifiedUser(email);
    const ip = nextTestClientIp();
    const { max } = authRateLimitRules["/sign-in/email"];

    for (let i = 0; i < max; i++) {
      const wrong = await post(
        "/sign-in/email",
        { email, password: `wrong password ${i}` },
        ip,
      );
      expect(wrong.status).toBe(401);
    }

    const right = await post(
      "/sign-in/email",
      { email, password: PASSWORD },
      ip,
    );

    expect(right.status).toBe(429);
    expect(right.headers.get("set-cookie")).toBeNull();
  });

  it("leaves other endpoints from the same IP alone", async () => {
    const ip = nextTestClientIp();
    await useUpLimit("/sign-in/email", ip);
    expect(
      (await post("/sign-in/email", bodyFor("/sign-in/email"), ip)).status,
    ).toBe(429);

    const session = await getSession(ip);
    const signUp = await post("/sign-up/email", bodyFor("/sign-up/email"), ip);

    expect(session.status).toBe(200);
    expect(signUp.status).toBe(200);
  });
});

describe("other endpoints", () => {
  it(`get the default limit of ${defaultRateLimit.max} per ${defaultRateLimit.window}s`, async () => {
    const ip = nextTestClientIp();

    for (let i = 0; i < defaultRateLimit.max; i++) {
      expect((await getSession(ip)).status).toBe(200);
    }

    expect((await getSession(ip)).status).toBe(429);
    expect((await getSession(nextTestClientIp())).status).toBe(200);
  });

  it("are not slowed by the stricter rules", async () => {
    const ip = nextTestClientIp();
    const { max } = authRateLimitRules["/sign-in/email"];

    for (let i = 0; i < max * 3; i++) {
      expect((await getSession(ip)).status).toBe(200);
    }
  });
});

describe("storage", () => {
  it("keeps the counters in the rate_limit table", async () => {
    const ip = nextTestClientIp();
    await post("/sign-in/email", bodyFor("/sign-in/email"), ip);

    const rows = await db.select().from(rateLimit);
    const row = rows.find((r) => r.key.includes(ip));

    expect(row).toMatchObject({ count: 1, lastRequest: START.getTime() });
    expect(row?.key).toContain("/sign-in/email");
  });

  it("shares the counters between server instances", async () => {
    // A second instance on the same database, like another serverless
    // function or a second container behind a load balancer.
    const otherInstance = createAuth(db, { mailer });
    const ip = nextTestClientIp();
    const path = "/sign-in/email";
    const { max } = authRateLimitRules[path];

    for (let i = 0; i < max; i++) {
      const instance = i % 2 === 0 ? auth : otherInstance;
      expect((await post(path, bodyFor(path), ip, instance)).status).toBe(401);
    }

    expect((await post(path, bodyFor(path), ip, otherInstance)).status).toBe(
      429,
    );
    expect((await post(path, bodyFor(path), ip, auth)).status).toBe(429);
  });
});
