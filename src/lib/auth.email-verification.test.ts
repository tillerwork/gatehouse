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
import { session, user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import {
  VERIFICATION_TOKEN_TTL_SECONDS,
  VERIFY_EMAIL_CALLBACK_URL,
} from "@/lib/email-verification";
import { createMemoryMailer } from "@/lib/mail/memory";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "email-verification-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");

const PASSWORD = "correct horse battery staple";

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
const mailer = createMemoryMailer();
let emailCounter = 0;

/** A fresh address per test, so tests sharing the file's database don't clash. */
function newEmail() {
  emailCounter += 1;
  return `verify-${emailCounter}@example.test`;
}

function signUp(email: string, name = "Test Person") {
  return auth.api.signUpEmail({ body: { name, email, password: PASSWORD } });
}

function signIn(email: string, password: string = PASSWORD) {
  return auth.api.signInEmail({ body: { email, password } });
}

/** The verification link in the latest email sent to `email`. */
function linkSentTo(email: string): URL {
  const message = mailer.latest(email);
  if (!message) throw new Error(`no email sent to ${email}`);
  const match = message.text.match(/https?:\/\/\S+/);
  if (!match) throw new Error("no link in the email");
  return new URL(match[0]);
}

/** Opens a link the way a browser would, without following the redirect. */
function open(link: URL | string) {
  return auth.handler(new Request(link, { redirect: "manual" }));
}

async function isVerified(email: string) {
  const [row] = await db
    .select({ emailVerified: user.emailVerified })
    .from(user)
    .where(eq(user.email, email));
  return row?.emailVerified;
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

describe("email verification config", () => {
  it("requires a verified email for email/password sign-in", async () => {
    const { options } = await auth.$context;

    expect(options.emailAndPassword?.requireEmailVerification).toBe(true);
    expect(options.emailVerification).toMatchObject({
      sendOnSignUp: true,
      expiresIn: VERIFICATION_TOKEN_TTL_SECONDS,
    });
    expect(VERIFICATION_TOKEN_TTL_SECONDS).toBe(3600);
    expect(options.emailVerification?.sendVerificationEmail).toEqual(
      expect.any(Function),
    );
  });
});

describe("sign-up", () => {
  it("sends exactly one email, to the new user, with a verification link", async () => {
    const email = newEmail();

    await signUp(email, "Ada");

    expect(mailer.messages).toHaveLength(1);
    const [message] = mailer.messages;
    expect(message.to).toBe(email);
    expect(message.subject).toBe("Verify your email for Gatehouse");
    expect(message.text).toContain("Hi Ada,");

    const link = linkSentTo(email);
    expect(link.origin).toBe(BASE_URL);
    expect(link.pathname).toBe("/api/auth/verify-email");
    expect(link.searchParams.get("token")).toEqual(expect.any(String));
    expect(link.searchParams.get("callbackURL")).toBe(
      VERIFY_EMAIL_CALLBACK_URL,
    );
    expect(message.html).toContain(link.searchParams.get("token"));
  });

  it("does not sign the user in", async () => {
    const email = newEmail();

    const result = await signUp(email);

    expect(result.token).toBeNull();
    expect(await sessionCount(email)).toBe(0);
    expect(await isVerified(email)).toBe(false);
  });

  it("sends nothing for an email that already has an account", async () => {
    const email = newEmail();
    await signUp(email);
    mailer.clear();

    await signUp(email);

    expect(mailer.messages).toHaveLength(0);
  });

  it("pins the link's callback even when the client asks for another", async () => {
    const email = newEmail();

    await auth.api.signUpEmail({
      body: {
        name: "Test Person",
        email,
        password: PASSWORD,
        callbackURL: "/somewhere-else",
      },
    });

    expect(linkSentTo(email).searchParams.get("callbackURL")).toBe(
      VERIFY_EMAIL_CALLBACK_URL,
    );
  });

  it("escapes the user's name in the HTML part", async () => {
    const email = newEmail();

    await signUp(email, '<img src=x onerror="alert(1)">');

    const message = mailer.latest(email)!;
    expect(message.html).not.toContain("<img");
    expect(message.html).toContain("&lt;img src=x onerror=&quot;alert(1)");
  });
});

describe("sign-in before verifying", () => {
  it("is blocked with 403 EMAIL_NOT_VERIFIED and creates no session", async () => {
    const email = newEmail();
    await signUp(email);

    await expect(signIn(email)).rejects.toMatchObject({
      statusCode: 403,
      body: { code: "EMAIL_NOT_VERIFIED" },
    });
    expect(await sessionCount(email)).toBe(0);
  });

  it("still answers a wrong password with 401, hiding the verification state", async () => {
    const email = newEmail();
    await signUp(email);

    await expect(signIn(email, "not the right password")).rejects.toMatchObject(
      {
        statusCode: 401,
        body: { code: "INVALID_EMAIL_OR_PASSWORD" },
      },
    );
  });
});

describe("the verification link", () => {
  it("verifies the email and redirects to the success page", async () => {
    const email = newEmail();
    await signUp(email);

    const response = await open(linkSentTo(email));

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(VERIFY_EMAIL_CALLBACK_URL);
    expect(await isVerified(email)).toBe(true);
  });

  it("lets the user sign in afterwards", async () => {
    const email = newEmail();
    await signUp(email);
    await open(linkSentTo(email));

    const result = await signIn(email);

    expect(result.token).toEqual(expect.any(String));
    expect(result.user).toMatchObject({ email, emailVerified: true });
  });

  it("does not sign the user in by itself", async () => {
    const email = newEmail();
    await signUp(email);

    const response = await open(linkSentTo(email));

    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await sessionCount(email)).toBe(0);
  });

  it("rejects a tampered token and leaves the email unverified", async () => {
    const email = newEmail();
    await signUp(email);
    const link = linkSentTo(email);
    const [header, payload, signature] = link.searchParams
      .get("token")!
      .split(".");
    // Change the signature's first character (all of its bits count).
    const first = signature[0] === "A" ? "B" : "A";
    link.searchParams.set(
      "token",
      `${header}.${payload}.${first}${signature.slice(1)}`,
    );

    const response = await open(link);

    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location")!, BASE_URL);
    expect(location.pathname).toBe("/verify-email");
    expect(location.searchParams.get("error")).toBe("INVALID_TOKEN");
    expect(await isVerified(email)).toBe(false);
  });

  it("rejects a token that is not a token at all", async () => {
    const link = new URL(`${BASE_URL}/api/auth/verify-email`);
    link.searchParams.set("token", "not-a-real-token");
    link.searchParams.set("callbackURL", VERIFY_EMAIL_CALLBACK_URL);

    const response = await open(link);

    const location = new URL(response.headers.get("location")!, BASE_URL);
    expect(location.searchParams.get("error")).toBe("INVALID_TOKEN");
  });

  it("rejects a token signed with another secret", async () => {
    const email = newEmail();
    await signUp(email);
    const { signJWT } = await import("better-auth/crypto");
    const forged = await signJWT(
      { email },
      "some-other-secret-".padEnd(48, "y"),
      3600,
    );
    const link = new URL(`${BASE_URL}/api/auth/verify-email`);
    link.searchParams.set("token", forged);
    link.searchParams.set("callbackURL", VERIFY_EMAIL_CALLBACK_URL);

    const response = await open(link);

    const location = new URL(response.headers.get("location")!, BASE_URL);
    expect(location.searchParams.get("error")).toBe("INVALID_TOKEN");
    expect(await isVerified(email)).toBe(false);
  });

  it("rejects an expired token after one hour", async () => {
    const email = newEmail();
    await signUp(email);
    const link = linkSentTo(email);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + (VERIFICATION_TOKEN_TTL_SECONDS + 60) * 1000);
    const response = await open(link);
    vi.useRealTimers();

    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location")!, BASE_URL);
    expect(location.pathname).toBe("/verify-email");
    expect(location.searchParams.get("error")).toBe("TOKEN_EXPIRED");
    expect(await isVerified(email)).toBe(false);
    await expect(signIn(email)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("refuses to redirect to another site", async () => {
    const email = newEmail();
    await signUp(email);
    const link = linkSentTo(email);
    link.searchParams.set("callbackURL", "https://evil.example/phish");

    const response = await open(link);

    expect(response.status).toBe(403);
    expect(response.headers.get("location")).toBeNull();
    expect(await isVerified(email)).toBe(false);
  });
});

describe("resending the email", () => {
  it("sends a new working link to an unverified user", async () => {
    const email = newEmail();
    await signUp(email);
    mailer.clear();

    const result = await auth.api.sendVerificationEmail({ body: { email } });

    expect(result).toEqual({ status: true });
    expect(mailer.messages).toHaveLength(1);
    await open(linkSentTo(email));
    expect(await isVerified(email)).toBe(true);
  });

  it("answers the same for an unknown email and sends nothing", async () => {
    const result = await auth.api.sendVerificationEmail({
      body: { email: "nobody-here@example.test" },
    });

    expect(result).toEqual({ status: true });
    expect(mailer.messages).toHaveLength(0);
  });

  it("answers the same for a verified email and sends nothing", async () => {
    const email = newEmail();
    await signUp(email);
    await open(linkSentTo(email));
    mailer.clear();

    const result = await auth.api.sendVerificationEmail({ body: { email } });

    expect(result).toEqual({ status: true });
    expect(mailer.messages).toHaveLength(0);
  });
});

describe("a failing mailer", () => {
  it("does not break sign-up and logs no token", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = createAuth(db, {
      mailer: {
        send: () => Promise.reject(new Error("provider is down")),
      },
    });
    const email = newEmail();

    const result = await broken.api.signUpEmail({
      body: { name: "Test Person", email, password: PASSWORD },
    });
    await vi.waitFor(() => expect(error).toHaveBeenCalled());

    expect(result.user.email).toBe(email);
    const logged = error.mock.calls.flat().map(String).join("\n");
    expect(logged).toContain("provider is down");
    expect(logged).not.toMatch(/token=|eyJ/);
    error.mockRestore();
  });
});
