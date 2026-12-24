import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { account as accountTable } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

// No request here reaches GitHub: linking is checked up to the authorize URL
// Better Auth hands back, and unlinking only touches the database.

const baseURL = "http://localhost:3000";

vi.stubEnv("BETTER_AUTH_URL", baseURL);
vi.stubEnv("BETTER_AUTH_SECRET", "account-linking-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");
vi.stubEnv("GITHUB_CLIENT_ID", "test-github-client-id");
vi.stubEnv("GITHUB_CLIENT_SECRET", "test-github-client-secret");
vi.stubEnv("GOOGLE_CLIENT_ID", "");
vi.stubEnv("GOOGLE_CLIENT_SECRET", "");

const { createAuth } = await import("./auth");
const { createTestSession } = await import("./auth-test-utils");

let db: TestDb;
let auth: ReturnType<typeof createAuth>;

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db);
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

/** POSTs JSON to an auth endpoint the way the browser client does. */
function post(path: string, body: unknown, headers?: Headers) {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("content-type", "application/json");
  requestHeaders.set("origin", baseURL);
  return auth.handler(
    new Request(`${baseURL}/api/auth${path}`, {
      method: "POST",
      headers: requestHeaders,
      body: JSON.stringify(body),
    }),
  );
}

async function signedInUser() {
  return createTestSession(db, {
    email: `linking-${crypto.randomUUID()}@example.test`,
  });
}

describe("linking a social account", () => {
  it("sends a signed-in user to GitHub with the app's callback", async () => {
    const { headers } = await signedInUser();

    const response = await post(
      "/link-social",
      { provider: "github", callbackURL: "/settings/accounts" },
      headers,
    );

    expect(response.status).toBe(200);
    const { url } = (await response.json()) as { url: string };
    const authorize = new URL(url);
    expect(authorize.origin).toBe("https://github.com");
    expect(authorize.searchParams.get("client_id")).toBe(
      "test-github-client-id",
    );
    expect(authorize.searchParams.get("redirect_uri")).toBe(
      `${baseURL}/api/auth/callback/github`,
    );
    expect(authorize.searchParams.get("state")).toBeTruthy();
  });

  it("refuses a signed-out request", async () => {
    const response = await post("/link-social", {
      provider: "github",
      callbackURL: "/settings/accounts",
    });

    expect(response.status).toBe(401);
  });

  it("refuses a provider that is not configured", async () => {
    const { headers } = await signedInUser();

    const response = await post(
      "/link-social",
      { provider: "google", callbackURL: "/settings/accounts" },
      headers,
    );

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
  });

  it("refuses a callback URL on another origin", async () => {
    const { headers } = await signedInUser();

    const response = await post(
      "/link-social",
      { provider: "github", callbackURL: "https://evil.example/steal" },
      headers,
    );

    expect(response.status).toBe(403);
  });
});

describe("unlinking an account", () => {
  async function addAccount(userId: string, providerId: string) {
    const id = crypto.randomUUID();
    await db.insert(accountTable).values({
      id,
      accountId: crypto.randomUUID(),
      providerId,
      userId,
      updatedAt: new Date(),
    });
    return id;
  }

  it("Better Auth itself refuses to unlink the last account", async () => {
    // Guards against `allowUnlinkingAll` ever being switched on.
    const { user, headers } = await signedInUser();
    const accountId = await addAccount(user.id, "github");

    const response = await post("/unlink-account", { accountId }, headers);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "FAILED_TO_UNLINK_LAST_ACCOUNT",
    });
    const rows = await db
      .select()
      .from(accountTable)
      .where(eq(accountTable.userId, user.id));
    expect(rows).toHaveLength(1);
  });

  it("will not unlink another user's account", async () => {
    const victim = await signedInUser();
    const victimAccount = await addAccount(victim.user.id, "github");
    await addAccount(victim.user.id, "credential");
    const attacker = await signedInUser();
    await addAccount(attacker.user.id, "github");
    await addAccount(attacker.user.id, "credential");

    const response = await post(
      "/unlink-account",
      { accountId: victimAccount },
      attacker.headers,
    );

    expect(response.status).toBe(400);
    const rows = await db
      .select()
      .from(accountTable)
      .where(eq(accountTable.id, victimAccount));
    expect(rows).toHaveLength(1);
  });
});
