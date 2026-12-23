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
import { session, user, verification } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import type { MailMessage } from "@/lib/mail";
import { createMemoryMailer } from "@/lib/mail/memory";
import {
  RESET_PASSWORD_PATH,
  RESET_PASSWORD_TOKEN_TTL_SECONDS,
} from "@/lib/password-reset";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "password-reset-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");

const OLD_PASSWORD = "correct horse battery staple";
const NEW_PASSWORD = "a brand new passphrase 42";
const SAME_ANSWER = {
  status: true,
  message:
    "If this email exists in our system, check your email for the reset link",
};

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
const mailer = createMemoryMailer();
let emailCounter = 0;

/** A fresh address per test, so tests sharing the file's database don't clash. */
function newEmail() {
  emailCounter += 1;
  return `reset-${emailCounter}@example.test`;
}

/** Signs up and marks the email verified (that flow has its own tests). */
async function createUser(email: string, name = "Test Person") {
  await auth.api.signUpEmail({
    body: { name, email, password: OLD_PASSWORD },
  });
  await db
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.email, email));
  mailer.clear();
}

function signIn(email: string, password: string) {
  return auth.api.signInEmail({ body: { email, password } });
}

function requestReset(email: string, redirectTo: string = RESET_PASSWORD_PATH) {
  return auth.api.requestPasswordReset({ body: { email, redirectTo } });
}

function resetPassword(token: string, newPassword: string = NEW_PASSWORD) {
  return auth.api.resetPassword({ body: { token, newPassword } });
}

/** The reset link in the latest email sent to `email`. */
function linkSentTo(email: string): URL {
  const message = mailer.latest(email);
  if (!message) throw new Error(`no email sent to ${email}`);
  const match = message.text.match(/https?:\/\/\S+/);
  if (!match) throw new Error("no link in the email");
  return new URL(match[0]);
}

/** The token at the end of the link's path, `/api/auth/reset-password/<token>`. */
function tokenFrom(link: URL): string {
  return link.pathname.split("/").at(-1)!;
}

/** Opens a link the way a browser would, without following the redirect. */
function open(link: URL | string) {
  return auth.handler(new Request(link, { redirect: "manual" }));
}

/** POSTs JSON to an auth endpoint through the HTTP handler. */
function post(path: string, body: unknown) {
  return auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE_URL },
      body: JSON.stringify(body),
    }),
  );
}

/** Signs in and returns a `cookie` header carrying the new session. */
async function signedInCookie(email: string, password: string) {
  const { headers } = await auth.api.signInEmail({
    body: { email, password },
    returnHeaders: true,
  });
  const setCookie = headers.get("set-cookie") ?? "";
  const pair = setCookie.split(";")[0];
  expect(pair).toContain("session_token=");
  return new Headers({ cookie: pair });
}

async function sessionCount(email: string) {
  const rows = await db
    .select({ id: session.id })
    .from(session)
    .innerJoin(user, eq(session.userId, user.id))
    .where(eq(user.email, email));
  return rows.length;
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

describe("password reset config", () => {
  it("is on, expires links after one hour and revokes sessions", async () => {
    const { options } = await auth.$context;

    expect(options.emailAndPassword).toMatchObject({
      resetPasswordTokenExpiresIn: RESET_PASSWORD_TOKEN_TTL_SECONDS,
      revokeSessionsOnPasswordReset: true,
    });
    expect(RESET_PASSWORD_TOKEN_TTL_SECONDS).toBe(3600);
    expect(options.emailAndPassword?.sendResetPassword).toEqual(
      expect.any(Function),
    );
  });
});

describe("requesting a reset", () => {
  it("sends exactly one email, to the user, with a reset link", async () => {
    const email = newEmail();
    await createUser(email, "Ada");

    const result = await requestReset(email);

    expect(result).toEqual(SAME_ANSWER);
    expect(mailer.messages).toHaveLength(1);
    const [message] = mailer.messages;
    expect(message.to).toBe(email);
    expect(message.subject).toBe("Reset your Gatehouse password");
    expect(message.text).toContain("Hi Ada,");

    const link = linkSentTo(email);
    expect(link.origin).toBe(BASE_URL);
    expect(link.pathname).toMatch(/^\/api\/auth\/reset-password\/[\w-]+$/);
    expect(link.searchParams.get("callbackURL")).toBe(RESET_PASSWORD_PATH);
    expect(message.html).toContain(tokenFrom(link));
  });

  it("answers an unknown email exactly the same and sends nothing", async () => {
    const known = newEmail();
    await createUser(known);

    const knownAnswer = await requestReset(known);
    mailer.clear();
    const unknownAnswer = await requestReset("nobody-here@example.test");

    expect(unknownAnswer).toEqual(knownAnswer);
    expect(mailer.messages).toHaveLength(0);
  });

  it("gives the same HTTP status and body for known and unknown emails", async () => {
    const known = newEmail();
    await createUser(known);

    const knownResponse = await post("/request-password-reset", {
      email: known,
      redirectTo: RESET_PASSWORD_PATH,
    });
    const unknownResponse = await post("/request-password-reset", {
      email: "still-nobody@example.test",
      redirectTo: RESET_PASSWORD_PATH,
    });

    expect(knownResponse.status).toBe(200);
    expect(unknownResponse.status).toBe(knownResponse.status);
    expect(await unknownResponse.json()).toEqual(await knownResponse.json());
  });

  it("answers without waiting for the mailer", async () => {
    const stuck = createAuth(db, {
      mailer: { send: () => new Promise<void>(() => {}) },
    });
    const email = newEmail();
    await createUser(email);

    const result = await stuck.api.requestPasswordReset({
      body: { email, redirectTo: RESET_PASSWORD_PATH },
    });

    expect(result).toEqual(SAME_ANSWER);
  });

  it("pins the link's callback even when the client asks for another", async () => {
    const email = newEmail();
    await createUser(email);

    await requestReset(email, "/somewhere-else");

    expect(linkSentTo(email).searchParams.get("callbackURL")).toBe(
      RESET_PASSWORD_PATH,
    );
  });

  it("refuses a redirect to another site", async () => {
    const email = newEmail();
    await createUser(email);

    const response = await post("/request-password-reset", {
      email,
      redirectTo: "https://evil.example/phish",
    });

    expect(response.status).toBe(403);
    expect(mailer.messages).toHaveLength(0);
  });

  it("escapes the user's name in the HTML part", async () => {
    const email = newEmail();
    await createUser(email, '<img src=x onerror="alert(1)">');

    await requestReset(email);

    const message = mailer.latest(email)!;
    expect(message.html).not.toContain("<img");
    expect(message.html).toContain("&lt;img src=x onerror=&quot;alert(1)");
  });
});

describe("the reset link", () => {
  it("redirects to /reset-password with the token", async () => {
    const email = newEmail();
    await createUser(email);
    await requestReset(email);
    const link = linkSentTo(email);

    const response = await open(link);

    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location")!, BASE_URL);
    expect(location.origin).toBe(BASE_URL);
    expect(location.pathname).toBe(RESET_PASSWORD_PATH);
    expect(location.searchParams.get("token")).toBe(tokenFrom(link));
  });

  it("does not sign the user in", async () => {
    const email = newEmail();
    await createUser(email);
    await requestReset(email);

    const response = await open(linkSentTo(email));

    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await sessionCount(email)).toBe(0);
  });

  it("redirects an unknown token with error=INVALID_TOKEN", async () => {
    const response = await open(
      `${BASE_URL}/api/auth/reset-password/not-a-real-token?callbackURL=${RESET_PASSWORD_PATH}`,
    );

    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location")!, BASE_URL);
    expect(location.pathname).toBe(RESET_PASSWORD_PATH);
    expect(location.searchParams.get("error")).toBe("INVALID_TOKEN");
    expect(location.searchParams.get("token")).toBeNull();
  });

  it("refuses to redirect to another site", async () => {
    const email = newEmail();
    await createUser(email);
    await requestReset(email);
    const link = linkSentTo(email);
    link.searchParams.set("callbackURL", "https://evil.example/phish");

    const response = await open(link);

    expect(response.status).toBe(403);
    expect(response.headers.get("location")).toBeNull();
  });
});

describe("setting the new password", () => {
  it("sets the new password with the token", async () => {
    const email = newEmail();
    await createUser(email);
    await requestReset(email);

    const result = await resetPassword(tokenFrom(linkSentTo(email)));

    expect(result).toEqual({ status: true });
    const signedIn = await signIn(email, NEW_PASSWORD);
    expect(signedIn.token).toEqual(expect.any(String));
    expect(signedIn.user.email).toBe(email);
  });

  it("makes the old password stop working", async () => {
    const email = newEmail();
    await createUser(email);
    await requestReset(email);

    await resetPassword(tokenFrom(linkSentTo(email)));

    await expect(signIn(email, OLD_PASSWORD)).rejects.toMatchObject({
      statusCode: 401,
      body: { code: "INVALID_EMAIL_OR_PASSWORD" },
    });
  });

  it("accepts the token only once", async () => {
    const email = newEmail();
    await createUser(email);
    await requestReset(email);
    const link = linkSentTo(email);
    const token = tokenFrom(link);
    await resetPassword(token);

    await expect(
      resetPassword(token, "a second new password 99"),
    ).rejects.toMatchObject({
      statusCode: 400,
      body: { code: "INVALID_TOKEN" },
    });
    // The first new password is still the one that works.
    await expect(
      signIn(email, "a second new password 99"),
    ).rejects.toMatchObject({ statusCode: 401 });
    expect((await signIn(email, NEW_PASSWORD)).token).toEqual(
      expect.any(String),
    );

    // The emailed link now lands on the error state too.
    const response = await open(link);
    const location = new URL(response.headers.get("location")!, BASE_URL);
    expect(location.searchParams.get("error")).toBe("INVALID_TOKEN");
  });

  it("deletes the token from the database once used", async () => {
    const email = newEmail();
    await createUser(email);
    await requestReset(email);
    const token = tokenFrom(linkSentTo(email));
    const identifier = `reset-password:${token}`;
    const stored = () =>
      db
        .select({ id: verification.id })
        .from(verification)
        .where(eq(verification.identifier, identifier));
    expect(await stored()).toHaveLength(1);

    await resetPassword(token);

    expect(await stored()).toHaveLength(0);
  });

  it("revokes every existing session of the user", async () => {
    const email = newEmail();
    await createUser(email);
    const laptop = await signedInCookie(email, OLD_PASSWORD);
    const phone = await signedInCookie(email, OLD_PASSWORD);
    expect(await sessionCount(email)).toBe(2);
    expect(await auth.api.getSession({ headers: laptop })).not.toBeNull();

    await requestReset(email);
    await resetPassword(tokenFrom(linkSentTo(email)));

    expect(await sessionCount(email)).toBe(0);
    expect(await auth.api.getSession({ headers: laptop })).toBeNull();
    expect(await auth.api.getSession({ headers: phone })).toBeNull();
  });

  it("leaves other users' sessions alone", async () => {
    const email = newEmail();
    const bystander = newEmail();
    await createUser(email);
    await createUser(bystander);
    const theirs = await signedInCookie(bystander, OLD_PASSWORD);

    await requestReset(email);
    await resetPassword(tokenFrom(linkSentTo(email)));

    expect(await auth.api.getSession({ headers: theirs })).not.toBeNull();
  });

  it("rejects an unknown token and changes nothing", async () => {
    const email = newEmail();
    await createUser(email);

    await expect(resetPassword("not-a-real-token")).rejects.toMatchObject({
      statusCode: 400,
      body: { code: "INVALID_TOKEN" },
    });
    expect((await signIn(email, OLD_PASSWORD)).token).toEqual(
      expect.any(String),
    );
  });

  it("rejects an expired token after one hour", async () => {
    const email = newEmail();
    await createUser(email);
    await requestReset(email);
    const link = linkSentTo(email);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(
      Date.now() + (RESET_PASSWORD_TOKEN_TTL_SECONDS + 60) * 1000,
    );
    await expect(resetPassword(tokenFrom(link))).rejects.toMatchObject({
      statusCode: 400,
      body: { code: "INVALID_TOKEN" },
    });
    const response = await open(link);
    vi.useRealTimers();

    const location = new URL(response.headers.get("location")!, BASE_URL);
    expect(location.searchParams.get("error")).toBe("INVALID_TOKEN");
    expect((await signIn(email, OLD_PASSWORD)).token).toEqual(
      expect.any(String),
    );
  });

  it("enforces the password policy and keeps the token usable", async () => {
    const email = newEmail();
    await createUser(email);
    await requestReset(email);
    const token = tokenFrom(linkSentTo(email));

    await expect(resetPassword(token, "short")).rejects.toMatchObject({
      statusCode: 400,
      body: { code: "PASSWORD_TOO_SHORT" },
    });
    await expect(resetPassword(token, "x".repeat(129))).rejects.toMatchObject({
      statusCode: 400,
      body: { code: "PASSWORD_TOO_LONG" },
    });

    expect(await resetPassword(token)).toEqual({ status: true });
  });
});

describe("a failing mailer", () => {
  it("does not change the answer and logs no token", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const attempted: MailMessage[] = [];
    const broken = createAuth(db, {
      mailer: {
        send: (message) => {
          attempted.push(message);
          return Promise.reject(new Error("provider is down"));
        },
      },
    });
    const email = newEmail();
    await createUser(email);

    const result = await broken.api.requestPasswordReset({
      body: { email, redirectTo: RESET_PASSWORD_PATH },
    });
    await vi.waitFor(() => expect(error).toHaveBeenCalled());

    expect(result).toEqual(SAME_ANSWER);
    const token = attempted[0].text.match(/reset-password\/([\w-]+)/)![1];
    const logged = error.mock.calls.flat().map(String).join("\n");
    expect(logged).toContain("password reset");
    expect(logged).toContain("provider is down");
    expect(logged).not.toContain(token);
    expect(logged).not.toContain("reset-password/");
    error.mockRestore();
  });
});
