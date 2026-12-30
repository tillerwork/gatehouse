import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  account as accountTable,
  passkey as passkeyTable,
  session as sessionTable,
} from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";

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

vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
vi.stubEnv("BETTER_AUTH_SECRET", "session-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const {
  getLinkedAccounts,
  getSession,
  listPasskeys,
  requireActionSession,
  requireSession,
  UnauthorizedError,
  unauthorizedResponse,
  withSession,
} = await import("./session");
const { createTestSession } = await import("./auth-test-utils");

function database(): TestDb {
  if (!testDb.current) throw new Error("test database was not created");
  return testDb.current;
}

/**
 * Awaits `promise`, which must reject with Next.js's redirect error, and
 * returns the URL it redirects to. `redirect()` throws an error whose digest
 * is `NEXT_REDIRECT;<type>;<url>;<status>;`.
 */
async function redirectTarget(promise: Promise<unknown>): Promise<string> {
  const error: unknown = await promise.then(
    () => {
      throw new Error("expected a redirect, but the call resolved");
    },
    (reason: unknown) => reason,
  );
  const digest = (error as { digest?: unknown }).digest;
  if (typeof digest !== "string" || !digest.startsWith("NEXT_REDIRECT;")) {
    throw error;
  }
  return digest.split(";")[2];
}

/** Signs a new user in and makes the next request carry their cookie. */
async function signIn() {
  const login = await createTestSession(database(), {
    name: "Grace Hopper",
    email: `grace-${crypto.randomUUID()}@example.test`,
  });
  requestHeaders.current = login.headers;
  return login;
}

/** Signs a user in, then moves their session's expiry into the past. */
async function signInWithExpiredSession() {
  const login = await signIn();
  await database()
    .update(sessionTable)
    .set({ expiresAt: new Date(Date.now() - 60_000) })
    .where(eq(sessionTable.id, login.session.id));
  return login;
}

beforeEach(() => {
  requestHeaders.current = new Headers();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe("getSession", () => {
  it("returns null when the request has no cookie", async () => {
    await expect(getSession()).resolves.toBeNull();
  });

  it("returns the user for a valid session cookie", async () => {
    const login = await createTestSession(database(), {
      name: "Ada Lovelace",
      email: "ada@example.test",
    });
    requestHeaders.current = login.headers;

    const result = await getSession();

    expect(result?.user).toMatchObject({
      id: login.user.id,
      name: "Ada Lovelace",
      email: "ada@example.test",
    });
    expect(result?.session).toMatchObject({
      id: login.session.id,
      userId: login.user.id,
    });
  });

  it("reads the cookie from the request headers", async () => {
    const login = await createTestSession(database());
    requestHeaders.current = new Headers({
      cookie: login.headers.get("cookie") ?? "",
    });

    const result = await getSession();

    expect(result?.user.id).toBe(login.user.id);
  });

  it("returns null for a session token with a forged signature", async () => {
    const login = await createTestSession(database());
    requestHeaders.current = new Headers({
      cookie: `${SESSION_COOKIE_NAME}=${login.token}.forged-signature`,
    });

    await expect(getSession()).resolves.toBeNull();
  });

  it("returns null once the session has expired", async () => {
    const login = await createTestSession(database());
    await database()
      .update(sessionTable)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(sessionTable.id, login.session.id));
    requestHeaders.current = login.headers;

    await expect(getSession()).resolves.toBeNull();
  });
});

describe("requireSession", () => {
  it("redirects to /sign-in when the request has no cookie", async () => {
    await expect(redirectTarget(requireSession())).resolves.toBe("/sign-in");
  });

  it("carries a safe callbackURL so the user comes back after sign-in", async () => {
    await expect(
      redirectTarget(requireSession({ callbackURL: "/settings?tab=2" })),
    ).resolves.toBe("/sign-in?callbackURL=%2Fsettings%3Ftab%3D2");
  });

  it("drops a callbackURL that points to another site", async () => {
    await expect(
      redirectTarget(requireSession({ callbackURL: "https://evil.example" })),
    ).resolves.toBe("/sign-in");
    await expect(
      redirectTarget(requireSession({ callbackURL: "//evil.example" })),
    ).resolves.toBe("/sign-in");
  });

  it("redirects when the session has expired", async () => {
    await signInWithExpiredSession();

    await expect(redirectTarget(requireSession())).resolves.toBe("/sign-in");
  });

  it("redirects for a session token with a forged signature", async () => {
    const login = await createTestSession(database());
    requestHeaders.current = new Headers({
      cookie: `${SESSION_COOKIE_NAME}=${login.token}.forged-signature`,
    });

    await expect(redirectTarget(requireSession())).resolves.toBe("/sign-in");
  });

  it("returns the user for a valid session", async () => {
    const login = await signIn();

    const result = await requireSession();

    expect(result.user).toMatchObject({
      id: login.user.id,
      name: "Grace Hopper",
    });
    expect(result.session.id).toBe(login.session.id);
  });
});

describe("requireActionSession", () => {
  it("throws UnauthorizedError when the request has no cookie", async () => {
    const error = await requireActionSession().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(UnauthorizedError);
    expect((error as InstanceType<typeof UnauthorizedError>).status).toBe(401);
  });

  it("throws UnauthorizedError when the session has expired", async () => {
    await signInWithExpiredSession();

    await expect(requireActionSession()).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it("never redirects, so an action caller can show the error", async () => {
    const error = await requireActionSession().catch((e: unknown) => e);

    expect((error as { digest?: unknown }).digest).toBeUndefined();
  });

  it("returns the user for a valid session", async () => {
    const login = await signIn();

    const result = await requireActionSession();

    expect(result.user.id).toBe(login.user.id);
  });
});

describe("withSession", () => {
  const handler = vi.fn(
    async (session: { user: { id: string } }, request: Request) =>
      Response.json({
        userId: session.user.id,
        path: new URL(request.url).pathname,
      }),
  );
  const GET = withSession(handler);
  const request = () => new Request("http://localhost:3000/api/me");

  beforeEach(() => {
    handler.mockClear();
  });

  it("answers 401 without running the handler when signed out", async () => {
    const response = await GET(request());

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Unauthorized" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(handler).not.toHaveBeenCalled();
  });

  it("answers 401 when the session has expired", async () => {
    await signInWithExpiredSession();

    const response = await GET(request());

    expect(response.status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });

  it("passes the session and the request to the handler", async () => {
    const login = await signIn();

    const response = await GET(request());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      userId: login.user.id,
      path: "/api/me",
    });
    expect(handler).toHaveBeenCalledOnce();
  });
});

describe("unauthorizedResponse", () => {
  it("is a JSON 401 that is never cached", async () => {
    const response = unauthorizedResponse();

    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});

/** Saves an account row for `userId`, as sign-up or an OAuth link would. */
async function linkAccount(
  userId: string,
  providerId: string,
  secrets: { password?: string; accessToken?: string } = {},
) {
  await database()
    .insert(accountTable)
    .values({
      id: crypto.randomUUID(),
      accountId: `${providerId}-${crypto.randomUUID()}`,
      providerId,
      userId,
      updatedAt: new Date(),
      ...secrets,
    });
}

describe("getLinkedAccounts", () => {
  it("returns an empty list when the request has no cookie", async () => {
    await expect(getLinkedAccounts()).resolves.toEqual([]);
  });

  it("returns an empty list when the session has expired", async () => {
    const login = await signInWithExpiredSession();
    await linkAccount(login.user.id, "credential");

    await expect(getLinkedAccounts()).resolves.toEqual([]);
  });

  it("returns an empty list for a forged session token", async () => {
    requestHeaders.current = new Headers({
      cookie: `${SESSION_COOKIE_NAME}=made-up.forged-signature`,
    });

    await expect(getLinkedAccounts()).resolves.toEqual([]);
  });

  it("lists the signed-in user's accounts by provider", async () => {
    const login = await signIn();
    await linkAccount(login.user.id, "credential");
    await linkAccount(login.user.id, "github");

    const accounts = await getLinkedAccounts();

    expect(accounts.map((account) => account.providerId).sort()).toEqual([
      "credential",
      "github",
    ]);
    for (const account of accounts) {
      expect(account.createdAt).toBeInstanceOf(Date);
    }
  });

  it("never lists another user's accounts", async () => {
    const other = await createTestSession(database(), {
      email: `other-${crypto.randomUUID()}@example.test`,
    });
    await linkAccount(other.user.id, "google");
    const login = await signIn();
    await linkAccount(login.user.id, "credential");

    const accounts = await getLinkedAccounts();

    expect(accounts.map((account) => account.providerId)).toEqual([
      "credential",
    ]);
  });

  it("returns only the provider and link date, never secrets", async () => {
    const login = await signIn();
    await linkAccount(login.user.id, "credential", {
      password: "hashed-password-value",
    });
    await linkAccount(login.user.id, "github", {
      accessToken: "fake-oauth-access-token-value",
    });

    const accounts = await getLinkedAccounts();

    for (const account of accounts) {
      expect(Object.keys(account).sort()).toEqual(["createdAt", "providerId"]);
    }
    const serialized = JSON.stringify(accounts);
    expect(serialized).not.toContain("hashed-password-value");
    expect(serialized).not.toContain("fake-oauth-access-token-value");
  });
});

/** Saves a passkey row for `userId`; `auth.passkey.test.ts` adds real ones. */
async function savePasskey(
  userId: string,
  values: Partial<typeof passkeyTable.$inferInsert> = {},
) {
  const id = crypto.randomUUID();
  await database()
    .insert(passkeyTable)
    .values({
      id,
      userId,
      name: "Work laptop",
      publicKey: "public-key-bytes",
      credentialID: `credential-${id}`,
      counter: 0,
      deviceType: "multiDevice",
      backedUp: true,
      transports: "internal",
      createdAt: new Date("2026-12-01T10:00:00Z"),
      aaguid: null,
      ...values,
    });
  return id;
}

describe("listPasskeys", () => {
  it("returns an empty list when the request has no cookie", async () => {
    await expect(listPasskeys()).resolves.toEqual([]);
  });

  it("returns an empty list when the session has expired", async () => {
    const login = await signInWithExpiredSession();
    await savePasskey(login.user.id);

    await expect(listPasskeys()).resolves.toEqual([]);
  });

  it("lists the signed-in user's passkeys, oldest first, with labels", async () => {
    const login = await signIn();
    const newer = await savePasskey(login.user.id, {
      name: null,
      aaguid: "08987058-cadc-4b81-b6e1-30de50dcbe96",
      backedUp: false,
      createdAt: new Date("2026-12-20T10:00:00Z"),
    });
    const older = await savePasskey(login.user.id);

    await expect(listPasskeys()).resolves.toEqual([
      {
        id: older,
        label: "Work laptop",
        createdAt: new Date("2026-12-01T10:00:00Z"),
        synced: true,
      },
      {
        id: newer,
        label: "Windows Hello",
        createdAt: new Date("2026-12-20T10:00:00Z"),
        synced: false,
      },
    ]);
  });

  it("never lists another user's passkeys", async () => {
    const other = await createTestSession(database(), {
      email: `other-${crypto.randomUUID()}@example.test`,
    });
    await savePasskey(other.user.id, { name: "Not yours" });
    const login = await signIn();
    const own = await savePasskey(login.user.id);

    const passkeys = await listPasskeys();

    expect(passkeys.map((item) => item.id)).toEqual([own]);
  });

  it("leaves out the credential id and public key", async () => {
    const login = await signIn();
    await savePasskey(login.user.id);

    const [item] = await listPasskeys();

    expect(Object.keys(item).sort()).toEqual([
      "createdAt",
      "id",
      "label",
      "synced",
    ]);
  });
});
