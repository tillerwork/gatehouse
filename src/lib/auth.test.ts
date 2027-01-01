import { sql } from "drizzle-orm";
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
import { user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const secret = "test-secret-".padEnd(48, "x");
const baseURL = "http://localhost:3000";

// Better Auth's built-in development secret, used when none is configured.
const BETTER_AUTH_DEFAULT_SECRET = "better-auth-secret-12345678901234567890";

let db: TestDb;

async function loadAuthModule() {
  vi.resetModules();
  return import("./auth");
}

function stubValidEnv() {
  vi.stubEnv("BETTER_AUTH_URL", baseURL);
  vi.stubEnv("BETTER_AUTH_SECRET", secret);
  vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");
}

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.$client.close();
});

beforeEach(() => {
  stubValidEnv();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("auth migrations", () => {
  it("create the Better Auth tables", async () => {
    const result = await db.execute<{ name: string }>(
      sql`select table_name as name from information_schema.tables
          where table_schema = 'public' order by table_name`,
    );

    expect(result.rows.map((row) => row.name)).toEqual([
      "account",
      "apikey",
      "device_code",
      "invitation",
      "jwks",
      "member",
      "organization",
      "passkey",
      "rate_limit",
      "security_event",
      "session",
      "team",
      "team_member",
      "two_factor",
      "user",
      "verification",
    ]);
  });
});

describe("createAuth", () => {
  it("starts a Better Auth instance on a PGlite database", async () => {
    const { createAuth } = await loadAuthModule();
    const auth = createAuth(db);

    const context = await auth.$context;

    expect(typeof auth.handler).toBe("function");
    expect(context.baseURL).toBe(`${baseURL}/api/auth`);
    expect(context.adapter.id).toBe("drizzle");
  });

  it("returns null from getSession when there are no cookies", async () => {
    const { createAuth } = await loadAuthModule();
    const auth = createAuth(db);

    const session = await auth.api.getSession({ headers: new Headers() });

    expect(session).toBeNull();
  });

  it("returns null from getSession for a forged session cookie", async () => {
    const { createAuth } = await loadAuthModule();
    const auth = createAuth(db);

    const session = await auth.api.getSession({
      headers: new Headers({
        cookie: `${SESSION_COOKIE_NAME}=forged-token.forged-signature`,
      }),
    });

    expect(session).toBeNull();
  });

  it("reads users through the Drizzle schema", async () => {
    const { createAuth } = await loadAuthModule();
    const auth = createAuth(db);
    const context = await auth.$context;

    await db
      .insert(user)
      .values({ id: "user-ada", name: "Ada", email: "ada@example.test" });
    const found =
      await context.internalAdapter.findUserByEmail("ada@example.test");

    expect(found?.user).toMatchObject({
      id: "user-ada",
      name: "Ada",
      emailVerified: false,
    });
    expect(found?.user.createdAt).toBeInstanceOf(Date);
  });
});

describe("origin check", () => {
  it("stays on even though NODE_ENV is test", async () => {
    // Better Auth skips callbackURL and origin validation when NODE_ENV is
    // "test"; the app pins it on so it can't be switched off by accident.
    expect(process.env.NODE_ENV).toBe("test");
    const { createAuth } = await loadAuthModule();
    const context = await createAuth(db).$context;

    expect(context.skipOriginCheck).toBe(false);
    expect(context.skipCSRFCheck).toBe(false);
  });
});

describe("auth secret", () => {
  it("comes from BETTER_AUTH_SECRET via env", async () => {
    const { createAuth } = await loadAuthModule();
    const context = await createAuth(db).$context;

    expect(context.secret).toBe(secret);
    expect(context.secret).not.toBe(BETTER_AUTH_DEFAULT_SECRET);
  });

  it("is required: the module fails to load without it", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "");

    await expect(loadAuthModule()).rejects.toThrow(
      "BETTER_AUTH_SECRET: is required",
    );
  });

  it("must be at least 32 characters", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "too-short");

    await expect(loadAuthModule()).rejects.toThrow(
      "BETTER_AUTH_SECRET: must be at least 32 characters",
    );
  });

  it("is never written to the console", async () => {
    const methods = ["log", "info", "warn", "error", "debug"] as const;
    const spies = methods.map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    );

    const { createAuth } = await loadAuthModule();
    const auth = createAuth(db);
    await auth.$context;
    await auth.api.getSession({ headers: new Headers() });
    await auth.api.getSession({
      headers: new Headers({ cookie: `${SESSION_COOKIE_NAME}=bad.value` }),
    });

    const output = spies
      .flatMap((spy) => spy.mock.calls)
      .flat()
      .map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg)))
      .join("\n");
    expect(output).not.toContain(secret);
  });
});
