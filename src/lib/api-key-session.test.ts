import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { authHttp } from "@/lib/auth-http-test-utils";
import {
  API_KEY_HEADER,
  API_KEY_NAME_MAX_LENGTH,
  API_KEY_PREFIX,
  API_KEY_RANDOM_LENGTH,
  API_KEY_RATE_LIMIT,
  API_KEY_START_LENGTH,
} from "@/lib/api-keys";
import { apikey as apikeyTable, user as userTable } from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

// `headers()` only works inside a Next.js request; each test sets what the
// incoming request carries.
const requestHeaders = vi.hoisted(() => ({ current: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => requestHeaders.current,
}));

const testDb = vi.hoisted(() => ({ current: undefined as TestDb | undefined }));

// Back the app's `auth` instance with a PGlite database instead of
// DATABASE_URL.
vi.mock("@/lib/db", async () => {
  const { createTestDb } = await import("@/lib/db/test-utils");
  testDb.current = await createTestDb();
  return { db: testDb.current };
});

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "api-key-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { auth } = await import("./auth");
const { apiKeyPluginOptions } = await import("./api-key-plugin");
const { listApiKeys } = await import("./api-key-session");
const { GET: getMe } = await import("@/app/api/me/route");
const { createTestSession } = await import("./auth-test-utils");

const http = authHttp(() => auth, BASE_URL);

function database(): TestDb {
  if (!testDb.current) throw new Error("test database was not created");
  return testDb.current;
}

/** A new signed-in user and the cookie their browser would send. */
async function signedInUser() {
  const login = await createTestSession(database(), {
    name: "Key Owner",
    email: `keys-${crypto.randomUUID()}@example.test`,
  });
  return { ...login, cookie: login.headers.get("cookie") ?? "" };
}

type CreatedKey = { id: string; key: string; start: string | null };

/** Creates a key over HTTP the way the settings page does. */
async function createKey(
  cookie: string,
  body: Record<string, unknown> = { name: "Deploy script" },
) {
  return http.post("/api-key/create", body, { cookie });
}

async function createdKey(cookie: string, name = "Deploy script") {
  const response = await createKey(cookie, { name });
  expect(response.status).toBe(200);
  return (await response.json()) as CreatedKey;
}

/** Calls `GET /api/me` with `key` in the header (or none). */
function callMe(key?: string, extra: HeadersInit = {}) {
  const headers = new Headers(extra);
  if (key !== undefined) headers.set(API_KEY_HEADER, key);
  return getMe(new Request(`${BASE_URL}/api/me`, { headers }));
}

beforeEach(() => {
  requestHeaders.current = new Headers();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe("API key config", () => {
  it("hashes keys, needs a name and never turns a key into a session", async () => {
    const { options } = await auth.$context;

    expect(options.plugins?.map(({ id }) => id)).toContain("api-key");
    expect(apiKeyPluginOptions()).toMatchObject({
      apiKeyHeaders: API_KEY_HEADER,
      defaultPrefix: API_KEY_PREFIX,
      defaultKeyLength: API_KEY_RANDOM_LENGTH,
      disableKeyHashing: false,
      requireName: true,
      maximumNameLength: API_KEY_NAME_MAX_LENGTH,
      enableMetadata: false,
      enableSessionForAPIKeys: false,
      storage: "database",
      rateLimit: {
        enabled: true,
        timeWindow: API_KEY_RATE_LIMIT.timeWindowMs,
        maxRequests: API_KEY_RATE_LIMIT.maxRequests,
      },
    });
  });
});

describe("creating a key", () => {
  it("returns the full key once, with the app's prefix", async () => {
    const owner = await signedInUser();

    const created = await createdKey(owner.cookie);

    expect(created.key.startsWith(API_KEY_PREFIX)).toBe(true);
    expect(created.key).toHaveLength(
      API_KEY_PREFIX.length + API_KEY_RANDOM_LENGTH,
    );
    expect(created.start).toBe(created.key.slice(0, API_KEY_START_LENGTH));
  });

  it("stores only a hash of the key", async () => {
    const owner = await signedInUser();
    const created = await createdKey(owner.cookie);

    const [row] = await database()
      .select()
      .from(apikeyTable)
      .where(eq(apikeyTable.id, created.id));

    expect(row.referenceId).toBe(owner.user.id);
    expect(row.key).not.toBe(created.key);
    expect(row.key).not.toContain(created.key.slice(API_KEY_START_LENGTH));
    expect(JSON.stringify(row)).not.toContain(created.key);
  });

  it("never returns the key again", async () => {
    const owner = await signedInUser();
    const created = await createdKey(owner.cookie);

    const list = await http.get("/api-key/list", { cookie: owner.cookie });
    const one = await http.get(`/api-key/get?id=${created.id}`, {
      cookie: owner.cookie,
    });

    expect(list.status).toBe(200);
    expect(one.status).toBe(200);
    const listed = await list.text();
    const fetched = await one.text();
    expect(listed).toContain(created.id);
    expect(listed).not.toContain(created.key);
    expect(fetched).not.toContain(created.key);
    for (const key of (JSON.parse(listed) as { apiKeys: object[] }).apiKeys) {
      expect(key).not.toHaveProperty("key");
    }
    expect(JSON.parse(fetched)).not.toHaveProperty("key");
  });

  it("refuses a signed-out request", async () => {
    const response = await createKey("");

    expect(response.status).toBe(401);
  });

  it("saves the name trimmed", async () => {
    const owner = await signedInUser();

    const created = await createdKey(owner.cookie, "  CI runner  ");

    const [row] = await database()
      .select()
      .from(apikeyTable)
      .where(eq(apikeyTable.id, created.id));
    expect(row.name).toBe("CI runner");
  });

  it.each([
    ["no name", {}],
    ["a blank name", { name: "   " }],
    [
      "a name that is too long",
      { name: "x".repeat(API_KEY_NAME_MAX_LENGTH + 1) },
    ],
    ["a name that is not text", { name: 42 }],
  ])("refuses %s", async (_label, body) => {
    const owner = await signedInUser();

    const response = await createKey(owner.cookie, body);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "INVALID_API_KEY_NAME",
    });
  });

  it("refuses a custom prefix, so every key can be recognised", async () => {
    const owner = await signedInUser();

    const response = await createKey(owner.cookie, {
      name: "Sneaky",
      prefix: "sk_live_",
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "INVALID_API_KEY_PREFIX",
    });
  });

  it.each([
    ["remaining", { remaining: 1_000_000 }],
    ["permissions", { permissions: { admin: ["all"] } }],
    ["a rate limit", { rateLimitEnabled: false }],
  ])("refuses to let the browser set %s", async (_label, extra) => {
    const owner = await signedInUser();

    const response = await createKey(owner.cookie, { name: "Key", ...extra });

    expect(response.status).toBe(400);
  });

  it("refuses an expiry longer than a year", async () => {
    const owner = await signedInUser();

    const response = await createKey(owner.cookie, {
      name: "Forever",
      expiresIn: 400 * 24 * 60 * 60,
    });

    expect(response.status).toBe(400);
  });
});

describe("GET /api/me", () => {
  it("answers with the key's user", async () => {
    const owner = await signedInUser();
    const { key } = await createdKey(owner.cookie);

    const response = await callMe(key);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      id: owner.user.id,
      name: "Key Owner",
      email: owner.user.email,
    });
  });

  it("records when the key was last used", async () => {
    const owner = await signedInUser();
    const created = await createdKey(owner.cookie);

    await callMe(created.key);

    const [row] = await database()
      .select()
      .from(apikeyTable)
      .where(eq(apikeyTable.id, created.id));
    expect(row.lastRequest).toBeInstanceOf(Date);
  });

  it("answers 401 without a key, with a made-up key and with a session cookie only", async () => {
    const owner = await signedInUser();

    const none = await callMe();
    const madeUp = await callMe(`${API_KEY_PREFIX}${"a".repeat(64)}`);
    const cookieOnly = await callMe(undefined, { cookie: owner.cookie });

    for (const response of [none, madeUp, cookieOnly]) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Unauthorized" });
    }
  });

  it("answers 401 for a deleted key", async () => {
    const owner = await signedInUser();
    const created = await createdKey(owner.cookie);
    expect((await callMe(created.key)).status).toBe(200);

    const deleted = await http.post(
      "/api-key/delete",
      { keyId: created.id },
      { cookie: owner.cookie },
    );

    expect(deleted.status).toBe(200);
    expect((await callMe(created.key)).status).toBe(401);
  });

  it("answers 401 for an expired key, and deletes it", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date() });
    const owner = await signedInUser();
    const response = await createKey(owner.cookie, {
      name: "Short",
      expiresIn: 24 * 60 * 60,
    });
    const created = (await response.json()) as CreatedKey;
    expect((await callMe(created.key)).status).toBe(200);

    vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);

    expect((await callMe(created.key)).status).toBe(401);
    const rows = await database()
      .select()
      .from(apikeyTable)
      .where(eq(apikeyTable.id, created.id));
    expect(rows).toHaveLength(0);
  });

  it("answers 401 for a banned user's key", async () => {
    const owner = await signedInUser();
    const { key } = await createdKey(owner.cookie);

    await database()
      .update(userTable)
      .set({ banned: true })
      .where(eq(userTable.id, owner.user.id));

    expect((await callMe(key)).status).toBe(401);
  });

  it(`answers 429 with Retry-After after ${API_KEY_RATE_LIMIT.maxRequests} requests in a minute`, async () => {
    const owner = await signedInUser();
    const { key } = await createdKey(owner.cookie);

    for (let i = 0; i < API_KEY_RATE_LIMIT.maxRequests; i++) {
      expect((await callMe(key)).status, `request ${i + 1}`).toBe(200);
    }
    const limited = await callMe(key);

    expect(limited.status).toBe(429);
    const retryAfter = Number(limited.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
  });
});

describe("a key is not a session", () => {
  it("does not sign anyone in to the auth API", async () => {
    const owner = await signedInUser();
    const { key } = await createdKey(owner.cookie);

    const session = await http.get("/get-session", {
      headers: { [API_KEY_HEADER]: key },
    });
    const created = await http.post(
      "/api-key/create",
      { name: "Made with a key" },
      { headers: { [API_KEY_HEADER]: key } },
    );

    expect(await session.json()).toBeNull();
    expect(created.status).toBe(401);
  });
});

describe("other users' keys", () => {
  it("are not listed", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    const created = await createdKey(owner.cookie);

    const list = await http.get("/api-key/list", { cookie: other.cookie });

    expect(list.status).toBe(200);
    expect(await list.text()).not.toContain(created.id);
  });

  it("cannot be read, renamed or deleted", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    const created = await createdKey(owner.cookie);

    const read = await http.get(`/api-key/get?id=${created.id}`, {
      cookie: other.cookie,
    });
    const renamed = await http.post(
      "/api-key/update",
      { keyId: created.id, name: "Mine now" },
      { cookie: other.cookie },
    );
    const deleted = await http.post(
      "/api-key/delete",
      { keyId: created.id },
      { cookie: other.cookie },
    );

    expect(read.status).toBe(404);
    expect(renamed.status).toBe(404);
    expect(deleted.status).toBe(404);
    expect((await callMe(created.key)).status).toBe(200);
  });
});

describe("listApiKeys()", () => {
  it("lists the signed-in user's own keys, without the key", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    const mine = await createdKey(owner.cookie, "Mine");
    const theirs = await createdKey(other.cookie, "Theirs");
    requestHeaders.current = owner.headers;

    const keys = await listApiKeys();

    expect(keys).toEqual([
      {
        id: mine.id,
        name: "Mine",
        start: mine.start,
        createdAt: expect.any(Date),
        lastRequest: null,
        expiresAt: null,
      },
    ]);
    expect(JSON.stringify(keys)).not.toContain(mine.key);
    expect(JSON.stringify(keys)).not.toContain(theirs.id);
  });

  it("returns nothing when signed out", async () => {
    await expect(listApiKeys()).resolves.toEqual([]);
  });
});

describe("deleting the account", () => {
  it("deletes the user's keys with it", async () => {
    const owner = await signedInUser();
    const { id, key } = await createdKey(owner.cookie);

    await auth.api.deleteUser({
      body: {},
      headers: new Headers({ cookie: owner.cookie }),
    });

    const rows = await database()
      .select()
      .from(apikeyTable)
      .where(eq(apikeyTable.id, id));
    expect(rows).toHaveLength(0);
    expect((await callMe(key)).status).toBe(401);
  });
});
