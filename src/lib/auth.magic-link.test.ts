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
import { account, session, user, verification } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";
import {
  MAGIC_LINK_ERROR_PATH,
  MAGIC_LINK_TOKEN_TTL_SECONDS,
} from "@/lib/magic-link";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";
import { newClientIpHeaders } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "magic-link-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");

const PASSWORD = "correct horse battery staple";
const SAME_ANSWER = { status: true };

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
const mailer = createMemoryMailer();
let emailCounter = 0;

/** A fresh address per test, so tests sharing the file's database don't clash. */
function newEmail() {
  emailCounter += 1;
  return `magic-${emailCounter}@example.test`;
}

/** Signs up with a password; `verified` marks the email verified directly. */
async function createUser(
  email: string,
  { name = "Test Person", verified = true } = {},
) {
  await auth.api.signUpEmail({ body: { name, email, password: PASSWORD } });
  if (verified) {
    await db
      .update(user)
      .set({ emailVerified: true })
      .where(eq(user.email, email));
  }
  mailer.clear();
}

/** POSTs JSON to an auth endpoint through the HTTP handler, from a new IP. */
function post(path: string, body: unknown) {
  return auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE_URL,
        ...newClientIpHeaders(),
      },
      body: JSON.stringify(body),
    }),
  );
}

/** Asks for a sign-in link the way the sign-in form does. */
function requestLink(email: string, callbackURL = "/dashboard") {
  return post("/sign-in/magic-link", { email, callbackURL });
}

/** Opens a link the way a browser would, without following the redirect. */
function open(link: URL | string) {
  return auth.handler(
    new Request(link, { redirect: "manual", headers: newClientIpHeaders() }),
  );
}

/** The sign-in link in the latest email sent to `email`. */
function linkSentTo(email: string): URL {
  const message = mailer.latest(email);
  if (!message) throw new Error(`no email sent to ${email}`);
  const match = message.text.match(/https?:\/\/\S+/);
  if (!match) throw new Error("no link in the email");
  return new URL(match[0]);
}

/** The session cookie a response sets, as a `cookie` header value, or null. */
function sessionCookieFrom(response: Response): string | null {
  for (const cookie of response.headers.getSetCookie()) {
    const pair = cookie.split(";")[0];
    const [name, value] = pair.split("=");
    if (name === SESSION_COOKIE_NAME && value) return pair;
  }
  return null;
}

async function sessionCount(email: string) {
  const rows = await db
    .select({ id: session.id })
    .from(session)
    .innerJoin(user, eq(session.userId, user.id))
    .where(eq(user.email, email));
  return rows.length;
}

/** Where a failed link sends the user, for `error`. */
function errorURL(error: string) {
  const target = new URL(MAGIC_LINK_ERROR_PATH, BASE_URL);
  target.searchParams.set("error", error);
  return target.toString();
}

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db, { mailer });
});

beforeEach(() => {
  mailer.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

describe("magic link config", () => {
  it("signs in existing accounts only, for 10 minutes, with hashed tokens", async () => {
    const { options } = await auth.$context;
    const plugin = options.plugins?.find(({ id }) => id === "magic-link");

    expect(plugin && "options" in plugin ? plugin.options : null).toMatchObject(
      {
        expiresIn: MAGIC_LINK_TOKEN_TTL_SECONDS,
        disableSignUp: true,
        storeToken: "hashed",
      },
    );
    expect(MAGIC_LINK_TOKEN_TTL_SECONDS).toBe(600);
  });
});

describe("asking for a link", () => {
  it("sends exactly one email, to the user, with a sign-in link", async () => {
    const email = newEmail();
    await createUser(email, { name: "Ada" });

    const response = await requestLink(email);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(SAME_ANSWER);
    expect(mailer.messages).toHaveLength(1);
    const [message] = mailer.messages;
    expect(message.to).toBe(email);
    expect(message.subject).toBe("Your Gatehouse sign-in link");
    expect(message.text).toContain("Hi Ada,");
    expect(message.text).toContain("works once, for 10 minutes");

    const link = linkSentTo(email);
    expect(link.origin).toBe(BASE_URL);
    expect(link.pathname).toBe("/api/auth/magic-link/verify");
    expect(link.searchParams.get("token")).toMatch(/^[A-Za-z]{32}$/);
    expect(link.searchParams.get("callbackURL")).toBe("/dashboard");
    expect(link.searchParams.get("errorCallbackURL")).toBe(
      MAGIC_LINK_ERROR_PATH,
    );
    expect(link.searchParams.has("newUserCallbackURL")).toBe(false);
  });

  it("answers an unknown email exactly the same, sends nothing and creates no account", async () => {
    const known = newEmail();
    await createUser(known);

    const knownResponse = await requestLink(known);
    mailer.clear();
    const unknown = "nobody-here@example.test";
    const unknownResponse = await requestLink(unknown);

    expect(unknownResponse.status).toBe(knownResponse.status);
    expect(await unknownResponse.json()).toEqual(await knownResponse.json());
    expect(mailer.messages).toHaveLength(0);
    const rows = await db.select().from(user).where(eq(user.email, unknown));
    expect(rows).toHaveLength(0);
  });

  it("answers the same for an account with two-factor on, and sends no link", async () => {
    const email = newEmail();
    await createUser(email);
    await db
      .update(user)
      .set({ twoFactorEnabled: true })
      .where(eq(user.email, email));

    const response = await requestLink(email);

    expect(await response.json()).toEqual(SAME_ANSWER);
    expect(mailer.messages).toHaveLength(1);
    const message = mailer.latest(email)!;
    expect(message.subject).toBe("Sign in to Gatehouse with your password");
    expect(message.text).toContain("two-factor authentication");
    expect(message.text).not.toContain("magic-link/verify");
    expect(message.text).not.toContain("token=");
    expect(message.text).toContain(`${BASE_URL}/sign-in`);
  });

  it("answers the same for a banned account, and sends nothing", async () => {
    const email = newEmail();
    await createUser(email);
    await db.update(user).set({ banned: true }).where(eq(user.email, email));

    const response = await requestLink(email);

    expect(await response.json()).toEqual(SAME_ANSWER);
    expect(mailer.messages).toHaveLength(0);
  });

  it("sends a link again once a ban has expired", async () => {
    const email = newEmail();
    await createUser(email);
    await db
      .update(user)
      .set({ banned: true, banExpires: new Date(Date.now() - 1000) })
      .where(eq(user.email, email));

    await requestLink(email);

    expect(mailer.messages).toHaveLength(1);
  });

  it("answers without waiting for the mailer", async () => {
    const stuck = createAuth(db, {
      mailer: { send: () => new Promise<void>(() => {}) },
    });
    const email = newEmail();
    await createUser(email);

    const result = await stuck.api.signInMagicLink({
      body: { email, callbackURL: "/dashboard" },
      headers: new Headers(),
    });

    expect(result).toEqual(SAME_ANSWER);
  });

  it("keeps a same-site callback path and its query", async () => {
    const email = newEmail();
    await createUser(email);

    await requestLink(email, "/settings?tab=2");

    expect(linkSentTo(email).searchParams.get("callbackURL")).toBe(
      "/settings?tab=2",
    );
  });

  it("turns an absolute callback, even on this site, into /dashboard", async () => {
    const email = newEmail();
    await createUser(email);

    await requestLink(email, `${BASE_URL}/settings`);

    expect(linkSentTo(email).searchParams.get("callbackURL")).toBe(
      "/dashboard",
    );
  });

  it("refuses a callback on another site and sends nothing", async () => {
    const email = newEmail();
    await createUser(email);

    const response = await requestLink(email, "https://evil.example/phish");

    expect(response.status).toBe(403);
    expect(mailer.messages).toHaveLength(0);
  });

  it("stores only a hash of the token", async () => {
    const email = newEmail();
    await createUser(email);

    await requestLink(email);

    const token = linkSentTo(email).searchParams.get("token")!;
    const rows = await db.select().from(verification);
    const stored = rows.filter((row) =>
      row.identifier.startsWith("magic-link:"),
    );
    expect(stored.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.identifier).not.toContain(token);
      expect(row.value).not.toContain(token);
    }
  });

  it("escapes the user's name in the HTML part", async () => {
    const email = newEmail();
    await createUser(email, { name: '<img src=x onerror="alert(1)">' });

    await requestLink(email);

    const message = mailer.latest(email)!;
    expect(message.html).not.toContain("<img");
    expect(message.html).toContain("&lt;img src=x onerror=&quot;alert(1)");
  });
});

describe("the link", () => {
  it("signs the user in and goes to the callback", async () => {
    const email = newEmail();
    await createUser(email);
    await requestLink(email, "/settings");

    const response = await open(linkSentTo(email));

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`${BASE_URL}/settings`);
    const cookie = sessionCookieFrom(response);
    expect(cookie).not.toBeNull();
    const current = await auth.api.getSession({
      headers: new Headers({ cookie: cookie! }),
    });
    expect(current?.user.email).toBe(email);
    expect(await sessionCount(email)).toBe(1);
  });

  it("is rejected the second time", async () => {
    const email = newEmail();
    await createUser(email);
    await requestLink(email);
    const link = linkSentTo(email);

    const first = await open(link);
    const second = await open(link);

    expect(first.status).toBe(302);
    expect(second.status).toBe(302);
    expect(second.headers.get("location")).toBe(errorURL("INVALID_TOKEN"));
    expect(sessionCookieFrom(second)).toBeNull();
    expect(await sessionCount(email)).toBe(1);
  });

  it("still works just before it expires", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date() });
    const email = newEmail();
    await createUser(email);
    await requestLink(email);

    vi.setSystemTime(Date.now() + (MAGIC_LINK_TOKEN_TTL_SECONDS - 5) * 1000);
    const response = await open(linkSentTo(email));

    expect(sessionCookieFrom(response)).not.toBeNull();
  });

  it("is rejected after 10 minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date() });
    const email = newEmail();
    await createUser(email);
    await requestLink(email);

    vi.setSystemTime(Date.now() + (MAGIC_LINK_TOKEN_TTL_SECONDS + 1) * 1000);
    const response = await open(linkSentTo(email));

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(errorURL("INVALID_TOKEN"));
    expect(sessionCookieFrom(response)).toBeNull();
    expect(await sessionCount(email)).toBe(0);
  });

  it("is rejected when tampered with", async () => {
    const email = newEmail();
    await createUser(email);
    await requestLink(email);
    const link = linkSentTo(email);
    const token = link.searchParams.get("token")!;
    link.searchParams.set(
      "token",
      `${token.slice(0, -1)}${token.endsWith("a") ? "b" : "a"}`,
    );

    const response = await open(link);

    expect(response.headers.get("location")).toBe(errorURL("INVALID_TOKEN"));
    expect(sessionCookieFrom(response)).toBeNull();
    expect(await sessionCount(email)).toBe(0);
  });

  it("refuses to redirect to another site", async () => {
    const email = newEmail();
    await createUser(email);
    await requestLink(email);
    const link = linkSentTo(email);
    link.searchParams.set("callbackURL", "https://evil.example/phish");

    const response = await open(link);

    expect(response.status).toBe(403);
    expect(sessionCookieFrom(response)).toBeNull();
    expect(await sessionCount(email)).toBe(0);
  });

  it("does not sign in an account that turned on two-factor after the link was sent", async () => {
    const email = newEmail();
    await createUser(email);
    await requestLink(email);
    await db
      .update(user)
      .set({ twoFactorEnabled: true })
      .where(eq(user.email, email));

    const response = await open(linkSentTo(email));

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      errorURL("TWO_FACTOR_REQUIRED"),
    );
    expect(sessionCookieFrom(response)).toBeNull();
    expect(await sessionCount(email)).toBe(0);
  });

  it("does not sign in an account banned after the link was sent", async () => {
    const email = newEmail();
    await createUser(email);
    await requestLink(email);
    await db.update(user).set({ banned: true }).where(eq(user.email, email));

    const response = await open(linkSentTo(email));

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(errorURL("BANNED_USER"));
    expect(sessionCookieFrom(response)).toBeNull();
    expect(await sessionCount(email)).toBe(0);
  });

  it("verifies an unverified account and drops the password set before that", async () => {
    // Someone could sign up with another person's address and a password of
    // their own; the inbox owner opening a link must not inherit it.
    const email = newEmail();
    await createUser(email, { verified: false });
    await requestLink(email);

    const response = await open(linkSentTo(email));

    expect(sessionCookieFrom(response)).not.toBeNull();
    const [row] = await db.select().from(user).where(eq(user.email, email));
    expect(row.emailVerified).toBe(true);
    const accounts = await db
      .select()
      .from(account)
      .where(eq(account.userId, row.id));
    expect(accounts.filter((a) => a.providerId === "credential")).toEqual([]);
    await expect(
      auth.api.signInEmail({ body: { email, password: PASSWORD } }),
    ).rejects.toMatchObject({ status: "UNAUTHORIZED" });
  });

  it("keeps the password of a verified account", async () => {
    const email = newEmail();
    await createUser(email);
    await requestLink(email);

    await open(linkSentTo(email));

    const result = await auth.api.signInEmail({
      body: { email, password: PASSWORD },
    });
    expect(result.user.email).toBe(email);
  });
});
