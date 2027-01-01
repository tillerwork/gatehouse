import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { authHttp } from "@/lib/auth-http-test-utils";
import { deviceCode, session, user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import {
  DEVICE_CODE_GRANT_TYPE,
  DEVICE_CODE_TTL_SECONDS,
  DEVICE_POLL_INTERVAL_SECONDS,
} from "@/lib/device-authorization";
import { authRateLimitRules } from "@/lib/rate-limit";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";
import { nextTestClientIp } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "device-auth-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");
const { createTestSession } = await import("@/lib/auth-test-utils");

const CLIENT_ID = "gatehouse-cli";

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
const http = authHttp(() => auth, BASE_URL);

type CodeAnswer = {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string;
  expires_in: number;
  interval: number;
};

/** Asks for a code the way a command-line tool does. */
async function requestCode(clientId = CLIENT_ID, ip?: string) {
  return http.post("/device/code", { client_id: clientId }, { ip });
}

async function newCode(): Promise<CodeAnswer> {
  const response = await requestCode();
  expect(response.status).toBe(200);
  return (await response.json()) as CodeAnswer;
}

/** Polls for the session the way the tool does. */
function poll(code: string, clientId = CLIENT_ID, ip?: string) {
  return http.post(
    "/device/token",
    {
      grant_type: DEVICE_CODE_GRANT_TYPE,
      device_code: code,
      client_id: clientId,
    },
    { ip },
  );
}

/** Moves the last poll back past the interval, instead of waiting for it. */
async function waitOutInterval(code: string) {
  await db
    .update(deviceCode)
    .set({
      lastPolledAt: new Date(
        Date.now() - (DEVICE_POLL_INTERVAL_SECONDS + 1) * 1000,
      ),
    })
    .where(eq(deviceCode.deviceCode, code));
}

/** A signed-in user, as a `cookie` header. */
async function signedIn() {
  const login = await createTestSession(db, {
    email: `device-${crypto.randomUUID()}@example.test`,
  });
  return { userId: login.user.id, cookie: login.headers.get("cookie") ?? "" };
}

/** The `/device` page's lookup, which claims the code for the caller. */
function lookUp(userCode: string, cookie?: string) {
  return http.get(`/device?user_code=${encodeURIComponent(userCode)}`, {
    cookie,
  });
}

function approve(userCode: string, cookie?: string) {
  return http.post("/device/approve", { userCode }, { cookie });
}

function deny(userCode: string, cookie?: string) {
  return http.post("/device/deny", { userCode }, { cookie });
}

async function sessionsOf(userId: string) {
  return db
    .select({ token: session.token })
    .from(session)
    .where(eq(session.userId, userId));
}

async function errorOf(response: Response) {
  return ((await response.json()) as { error?: string }).error;
}

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db);
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

describe("device authorization config", () => {
  it("uses short-lived codes, a 5-second interval and the app's /device page", async () => {
    const { options } = await auth.$context;
    const plugin = options.plugins?.find(
      ({ id }) => id === "device-authorization",
    );

    expect(plugin && "options" in plugin ? plugin.options : null).toMatchObject(
      {
        expiresIn: `${DEVICE_CODE_TTL_SECONDS}s`,
        interval: `${DEVICE_POLL_INTERVAL_SECONDS}s`,
        verificationUri: "/device",
      },
    );
  });
});

describe("the device flow", () => {
  it("gives the tool a session once the user approves the code", async () => {
    const code = await newCode();
    expect(code).toMatchObject({
      verification_uri: `${BASE_URL}/device`,
      expires_in: DEVICE_CODE_TTL_SECONDS,
      interval: DEVICE_POLL_INTERVAL_SECONDS,
    });
    expect(code.user_code).toMatch(/^[A-Z2-9]{8}$/);
    expect(
      new URL(code.verification_uri_complete).searchParams.get("user_code"),
    ).toBe(code.user_code);

    const waiting = await poll(code.device_code);
    expect(waiting.status).toBe(400);
    expect(await errorOf(waiting)).toBe("authorization_pending");

    const { userId, cookie } = await signedIn();
    const before = await sessionsOf(userId);
    const lookup = await lookUp(code.user_code, cookie);
    expect(lookup.status).toBe(200);
    expect(await lookup.json()).toMatchObject({
      status: "pending",
      client_id: CLIENT_ID,
    });
    expect((await approve(code.user_code, cookie)).status).toBe(200);

    await waitOutInterval(code.device_code);
    const granted = await poll(code.device_code);
    expect(granted.status).toBe(200);
    const body = (await granted.json()) as {
      access_token: string;
      token_type: string;
    };
    expect(body.token_type).toBe("Bearer");
    const after = await sessionsOf(userId);
    expect(after).toHaveLength(before.length + 1);
    expect(after.map(({ token }) => token)).toContain(body.access_token);
  });

  it("accepts the code typed in lower case with a dash", async () => {
    const code = await newCode();
    const { cookie } = await signedIn();
    const typed =
      `${code.user_code.slice(0, 4)}-${code.user_code.slice(4)}`.toLowerCase();

    expect((await lookUp(typed, cookie)).status).toBe(200);
    expect((await approve(typed, cookie)).status).toBe(200);
  });

  it("works once: a used code gets no second session", async () => {
    const code = await newCode();
    const { userId, cookie } = await signedIn();
    await lookUp(code.user_code, cookie);
    await approve(code.user_code, cookie);
    await waitOutInterval(code.device_code);
    expect((await poll(code.device_code)).status).toBe(200);
    const count = (await sessionsOf(userId)).length;

    await waitOutInterval(code.device_code);
    const again = await poll(code.device_code);

    expect(again.status).toBe(400);
    expect(await errorOf(again)).toBe("invalid_grant");
    expect(await sessionsOf(userId)).toHaveLength(count);
    // The user code cannot be approved again either.
    expect((await approve(code.user_code, cookie)).status).toBe(400);
  });

  it("gives no session for a denied code, and forgets it", async () => {
    const code = await newCode();
    const { userId, cookie } = await signedIn();
    const count = (await sessionsOf(userId)).length;
    await lookUp(code.user_code, cookie);

    expect((await deny(code.user_code, cookie)).status).toBe(200);
    await waitOutInterval(code.device_code);
    const denied = await poll(code.device_code);
    expect(denied.status).toBe(400);
    expect(await errorOf(denied)).toBe("access_denied");

    await waitOutInterval(code.device_code);
    expect(await errorOf(await poll(code.device_code))).toBe("invalid_grant");
    expect(await sessionsOf(userId)).toHaveLength(count);
  });

  it("gives no session for an expired code, even an approved one", async () => {
    const code = await newCode();
    const { userId, cookie } = await signedIn();
    const count = (await sessionsOf(userId)).length;
    await lookUp(code.user_code, cookie);
    await approve(code.user_code, cookie);
    await db
      .update(deviceCode)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(deviceCode.deviceCode, code.device_code));

    await waitOutInterval(code.device_code);
    const expired = await poll(code.device_code);

    expect(expired.status).toBe(400);
    expect(await errorOf(expired)).toBe("expired_token");
    expect(await sessionsOf(userId)).toHaveLength(count);
  });

  it("refuses to look up or approve an expired code", async () => {
    const code = await newCode();
    const { cookie } = await signedIn();
    await db
      .update(deviceCode)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(deviceCode.deviceCode, code.device_code));

    const lookup = await lookUp(code.user_code, cookie);
    expect(lookup.status).toBe(400);
    expect(await errorOf(lookup)).toBe("expired_token");
    expect(await errorOf(await approve(code.user_code, cookie))).toBe(
      "expired_token",
    );
  });

  it("answers slow_down to a poll within the interval", async () => {
    const code = await newCode();

    expect(await errorOf(await poll(code.device_code))).toBe(
      "authorization_pending",
    );
    const tooSoon = await poll(code.device_code);

    expect(tooSoon.status).toBe(400);
    expect(await errorOf(tooSoon)).toBe("slow_down");
  });
});

describe("clients", () => {
  it("refuses a code for a client id that is not allowed", async () => {
    const response = await requestCode("someone-elses-tool");

    expect(response.status).toBe(400);
    expect(await errorOf(response)).toBe("invalid_client");
    expect(
      await db
        .select()
        .from(deviceCode)
        .where(eq(deviceCode.clientId, "someone-elses-tool")),
    ).toHaveLength(0);
  });

  it("refuses to poll with a client id that is not allowed", async () => {
    const code = await newCode();

    const response = await poll(code.device_code, "someone-elses-tool");

    expect(response.status).toBe(400);
    expect(await errorOf(response)).toBe("invalid_client");
  });
});

describe("who may approve", () => {
  it("shows a signed-out visitor nothing and does not claim the code", async () => {
    const code = await newCode();

    const lookup = await lookUp(code.user_code);

    expect(lookup.status).toBe(200);
    const body = (await lookup.json()) as Record<string, unknown>;
    expect(body).not.toHaveProperty("client_id");
    const [row] = await db
      .select({ userId: deviceCode.userId })
      .from(deviceCode)
      .where(eq(deviceCode.deviceCode, code.device_code));
    expect(row.userId).toBeNull();
  });

  it("refuses approve and deny from a signed-out visitor", async () => {
    const code = await newCode();

    const approved = await approve(code.user_code);
    const denied = await deny(code.user_code);

    expect(approved.status).toBe(401);
    expect(denied.status).toBe(401);
    await waitOutInterval(code.device_code);
    expect(await errorOf(await poll(code.device_code))).toBe(
      "authorization_pending",
    );
  });

  it("refuses a forged session cookie", async () => {
    const code = await newCode();

    const response = await approve(
      code.user_code,
      `${SESSION_COOKIE_NAME}=made-up.forged-signature`,
    );

    expect(response.status).toBe(401);
  });

  it("lets only the user who claimed the code approve it", async () => {
    const code = await newCode();
    const owner = await signedIn();
    const other = await signedIn();
    await lookUp(code.user_code, owner.cookie);

    const lookup = await lookUp(code.user_code, other.cookie);
    expect(await lookup.json()).not.toHaveProperty("client_id");
    const response = await approve(code.user_code, other.cookie);

    expect(response.status).toBe(403);
    expect(await errorOf(response)).toBe("access_denied");
    expect((await deny(code.user_code, other.cookie)).status).toBe(403);
  });

  it("gives no session when the user who approved is banned before the poll", async () => {
    const code = await newCode();
    const { userId, cookie } = await signedIn();
    await lookUp(code.user_code, cookie);
    await approve(code.user_code, cookie);
    await db.update(user).set({ banned: true }).where(eq(user.id, userId));
    await db.delete(session).where(eq(session.userId, userId));

    await waitOutInterval(code.device_code);
    const response = await poll(code.device_code);

    expect(response.status).toBe(403);
    expect(await response.text()).not.toContain("access_token");
    expect(await sessionsOf(userId)).toHaveLength(0);
  });
});

describe("rate limits", () => {
  it("limits asking for codes from one IP", async () => {
    const ip = nextTestClientIp();
    const { max } = authRateLimitRules["/device/code"];

    for (let i = 0; i < max; i += 1) {
      expect((await requestCode(CLIENT_ID, ip)).status).toBe(200);
    }
    expect((await requestCode(CLIENT_ID, ip)).status).toBe(429);
  });

  it("limits polling from one IP", async () => {
    const ip = nextTestClientIp();
    const code = await newCode();
    const { max } = authRateLimitRules["/device/token"];

    for (let i = 0; i < max; i += 1) {
      expect((await poll(code.device_code, CLIENT_ID, ip)).status).toBe(400);
    }
    expect((await poll(code.device_code, CLIENT_ID, ip)).status).toBe(429);
  });
});
