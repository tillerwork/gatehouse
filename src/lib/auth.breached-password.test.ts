import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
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
  PASSWORD_COMPROMISED,
  PASSWORD_COMPROMISED_MESSAGE,
} from "@/lib/breached-password";
import { account, session, user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";
import { RESET_PASSWORD_PATH } from "@/lib/password-reset";
import { nextTestClientIp } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves the breached-password check end to end, through real HTTP requests
 * to the auth handler on a PGlite database, with Better Auth's own
 * `isPasswordCompromised` doing the lookup. `fetch` is stubbed with a fake
 * Have I Been Pwned range API, so nothing reaches the network: a breached
 * password is refused on sign-up, reset and change and nothing is saved, a
 * clean one is accepted, only the 5-character hash prefix is sent, and the
 * check fails open (with a log line that holds no password) when the
 * service errors, is unreachable or does not answer in time.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv(
  "BETTER_AUTH_SECRET",
  "breached-password-test-secret-".padEnd(48, "x"),
);
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");

const RANGE_API = "https://api.pwnedpasswords.com/range/";
const BREACHED = "password1234567";
const ALSO_BREACHED = "qwertyuiop123456";
const CLEAN = "violet lantern orbits quietly";
const CLEAN_2 = "copper meadow hums at dusk";

function sha1(password: string) {
  return createHash("sha1").update(password).digest("hex").toUpperCase();
}

const breachedHashes = new Set([sha1(BREACHED), sha1(ALSO_BREACHED)]);

/** How the fake service answers: normally, with an error, not at all. */
let mode: "ok" | "error-status" | "network-error" | "hang" = "ok";

type SentRequest = { url: string; init?: RequestInit };
const sent: SentRequest[] = [];

/**
 * A fake of the range API: for `GET /range/<prefix>` it returns the
 * `SUFFIX:COUNT` lines of every breached hash with that prefix, plus padding
 * lines with a count of 0, as the real service does with `Add-Padding`.
 */
const fakeFetch = vi.fn(
  async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    sent.push({ url, init });
    if (!url.startsWith(RANGE_API)) {
      throw new Error(`unexpected request to ${url}`);
    }
    if (mode === "network-error") throw new TypeError("fetch failed");
    if (mode === "hang") return new Promise<Response>(() => {});
    if (mode === "error-status") {
      return new Response("Service Unavailable", { status: 503 });
    }
    const prefix = url.slice(RANGE_API.length);
    const lines = [...breachedHashes]
      .filter((hash) => hash.startsWith(prefix))
      .map((hash) => `${hash.slice(5)}:4821`);
    lines.push("0000000000000000000000000000000000A:0");
    return new Response(lines.join("\r\n"), {
      status: 200,
      headers: { "content-type": "text/plain" },
    });
  },
);

let db: TestDb;
const mailer = createMemoryMailer();
const warn = vi.fn<(message: string) => void>();
let auth: ReturnType<typeof createAuth>;
let emailCounter = 0;

function newEmail() {
  emailCounter += 1;
  return `breach-${emailCounter}@example.test`;
}

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db, { mailer, breachedPasswords: { enabled: true, warn } });
});

beforeEach(() => {
  vi.stubGlobal("fetch", fakeFetch);
  mode = "ok";
  sent.length = 0;
  warn.mockClear();
  fakeFetch.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

type Json = Record<string, unknown>;

/** POSTs JSON from the app's own origin, from a new client IP each time. */
async function post(
  instance: ReturnType<typeof createAuth>,
  path: string,
  body: unknown,
  cookie?: string,
) {
  const response = await instance.handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE_URL,
        "x-forwarded-for": nextTestClientIp(),
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
  const text = await response.text();
  return { status: response.status, text, body: JSON.parse(text) as Json };
}

function signUp(
  email: string,
  password: string,
  instance: ReturnType<typeof createAuth> = auth,
) {
  return post(instance, "/sign-up/email", {
    name: "Grace Hopper",
    email,
    password,
  });
}

async function userCount(email: string) {
  return (await db.select().from(user).where(eq(user.email, email))).length;
}

/** A verified email/password user with the password `CLEAN`. */
async function verifiedUser() {
  const email = newEmail();
  // Saved with the check off, so the setup does not count as a lookup.
  await createAuth(db, { mailer }).api.signUpEmail({
    body: { name: "Grace Hopper", email, password: CLEAN },
  });
  await db
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.email, email));
  const [row] = await db.select().from(user).where(eq(user.email, email));
  return { email, id: row.id };
}

async function signInCookie(email: string, password: string) {
  const { headers } = await auth.api.signInEmail({
    body: { email, password },
    returnHeaders: true,
  });
  return headers
    .getSetCookie()
    .map((header) => header.split(";")[0])
    .join("; ");
}

async function passwordHash(userId: string) {
  const [row] = await db
    .select({ password: account.password })
    .from(account)
    .where(
      and(eq(account.userId, userId), eq(account.providerId, "credential")),
    );
  return row?.password ?? null;
}

async function sessionCount(userId: string) {
  const rows = await db
    .select({ id: session.id })
    .from(session)
    .where(eq(session.userId, userId));
  return rows.length;
}

function expectCompromised(
  result: { status: number; text: string; body: Json },
  password: string,
) {
  expect(result.status).toBe(400);
  expect(result.body.code).toBe(PASSWORD_COMPROMISED);
  expect(result.body.message).toBe(PASSWORD_COMPROMISED_MESSAGE);
  expect(result.text).not.toContain(password);
}

describe("sign-up", () => {
  it("refuses a breached password and creates no account", async () => {
    const email = newEmail();
    const result = await signUp(email, BREACHED);

    expectCompromised(result, BREACHED);
    expect(await userCount(email)).toBe(0);
  });

  it("accepts a password that is not in the list", async () => {
    const email = newEmail();
    const result = await signUp(email, CLEAN);

    expect(result.status).toBe(200);
    expect(await userCount(email)).toBe(1);
    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });

  it("answers the same for an existing email, so it reveals no accounts", async () => {
    const { email } = await verifiedUser();
    const existing = await signUp(email, BREACHED);
    const fresh = await signUp(newEmail(), BREACHED);

    expect(existing.status).toBe(fresh.status);
    expect(existing.body).toEqual(fresh.body);
  });

  it("does not look up a password that breaks the length rules", async () => {
    const result = await signUp(newEmail(), "short");

    expect(result.status).toBe(400);
    expect(result.body.code).toBe("PASSWORD_TOO_SHORT");
    expect(fakeFetch).not.toHaveBeenCalled();
  });
});

describe("what is sent to Have I Been Pwned", () => {
  it("only the first 5 characters of the SHA-1 hash, never the password", async () => {
    await signUp(newEmail(), CLEAN);

    expect(sent).toHaveLength(1);
    const [request] = sent;
    const hash = sha1(CLEAN);
    expect(request.url).toBe(`${RANGE_API}${hash.slice(0, 5)}`);
    expect(request.init?.method ?? "GET").toBe("GET");
    expect(request.init?.body ?? null).toBeNull();

    const everything = JSON.stringify(request);
    expect(everything).not.toContain(CLEAN);
    expect(everything).not.toContain(hash.slice(5));
    expect(everything.toUpperCase()).not.toContain(hash);
  });

  it("asks for padded answers, so the response size says nothing either", async () => {
    await signUp(newEmail(), CLEAN);

    const headers = new Headers(sent[0].init?.headers);
    expect(headers.get("Add-Padding")).toBe("true");
  });
});

describe("password reset", () => {
  async function resetToken(email: string) {
    mailer.clear();
    await auth.api.requestPasswordReset({
      body: { email, redirectTo: RESET_PASSWORD_PATH },
    });
    const message = await vi.waitFor(() => {
      const latest = mailer.latest(email);
      if (!latest) throw new Error("no email yet");
      return latest;
    });
    const link = new URL(message.text.match(/https?:\/\/\S+/)![0]);
    return link.pathname.split("/").at(-1)!;
  }

  it("refuses a breached new password and keeps the old one and the token", async () => {
    const grace = await verifiedUser();
    const before = await passwordHash(grace.id);
    const token = await resetToken(grace.email);

    const refused = await post(auth, "/reset-password", {
      token,
      newPassword: BREACHED,
    });

    expectCompromised(refused, BREACHED);
    expect(await passwordHash(grace.id)).toBe(before);

    // The link still works for a clean password.
    const accepted = await post(auth, "/reset-password", {
      token,
      newPassword: CLEAN_2,
    });
    expect(accepted.status).toBe(200);
    expect(await passwordHash(grace.id)).not.toBe(before);
  });
});

describe("changing the password", () => {
  it("refuses a breached new password and changes nothing", async () => {
    const grace = await verifiedUser();
    const cookie = await signInCookie(grace.email, CLEAN);
    const before = await passwordHash(grace.id);
    const sessions = await sessionCount(grace.id);

    const result = await post(
      auth,
      "/change-password",
      {
        currentPassword: CLEAN,
        newPassword: ALSO_BREACHED,
        revokeOtherSessions: true,
      },
      cookie,
    );

    expectCompromised(result, ALSO_BREACHED);
    expect(await passwordHash(grace.id)).toBe(before);
    expect(await sessionCount(grace.id)).toBe(sessions);
  });

  it("accepts a clean new password", async () => {
    const grace = await verifiedUser();
    const cookie = await signInCookie(grace.email, CLEAN);

    const result = await post(
      auth,
      "/change-password",
      { currentPassword: CLEAN, newPassword: CLEAN_2 },
      cookie,
    );

    expect(result.status).toBe(200);
    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });

  it("refuses a breached password from a signed-out request without saving anything", async () => {
    const result = await post(auth, "/change-password", {
      currentPassword: CLEAN,
      newPassword: BREACHED,
    });

    expectCompromised(result, BREACHED);
  });
});

describe("when the service cannot answer (fails open)", () => {
  function expectWarnedOnce() {
    expect(warn).toHaveBeenCalledTimes(1);
    const [line] = warn.mock.calls[0];
    expect(line).toMatch(/^\[auth\] breached-password check unavailable/);
    expect(line).not.toContain(BREACHED);
    expect(line).not.toContain(sha1(BREACHED));
    expect(line).not.toContain(sha1(BREACHED).slice(0, 5));
  }

  it("accepts the password and logs one line on an error status", async () => {
    mode = "error-status";
    const email = newEmail();
    const result = await signUp(email, BREACHED);

    expect(result.status).toBe(200);
    expect(await userCount(email)).toBe(1);
    expectWarnedOnce();
    expect(warn.mock.calls[0][0]).toContain("503");
  });

  it("accepts the password and logs one line when the network fails", async () => {
    mode = "network-error";
    const email = newEmail();
    const result = await signUp(email, BREACHED);

    expect(result.status).toBe(200);
    expect(await userCount(email)).toBe(1);
    expectWarnedOnce();
  });

  it("accepts the password when there is no answer in time", async () => {
    mode = "hang";
    const quick = createAuth(db, {
      mailer,
      breachedPasswords: { enabled: true, warn, timeoutMs: 50 },
    });
    const email = newEmail();
    const result = await signUp(email, BREACHED, quick);

    expect(result.status).toBe(200);
    expect(await userCount(email)).toBe(1);
    expectWarnedOnce();
    expect(warn.mock.calls[0][0]).toContain("no answer in 50 ms");
  });

  it("does not log when the service answers", async () => {
    await signUp(newEmail(), CLEAN);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("turning the check off", () => {
  it("BREACHED_PASSWORD_CHECK=false (as in these tests) makes no lookups", async () => {
    const off = createAuth(db, { mailer });
    const email = newEmail();
    const result = await signUp(email, BREACHED, off);

    expect(result.status).toBe(200);
    expect(fakeFetch).not.toHaveBeenCalled();
  });
});
