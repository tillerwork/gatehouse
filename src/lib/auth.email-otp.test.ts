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
import {
  authHttp,
  codeSentTo,
  createVerifiedUser,
  sessionCookieFrom,
} from "@/lib/auth-http-test-utils";
import { account, session, user, verification } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import {
  EMAIL_OTP_ALLOWED_ATTEMPTS,
  EMAIL_OTP_DISABLED_PATHS,
  EMAIL_OTP_LENGTH,
  EMAIL_OTP_TTL_SECONDS,
} from "@/lib/email-otp";
import { createMemoryMailer } from "@/lib/mail/memory";
import { authRateLimitRules } from "@/lib/rate-limit";
import { nextTestClientIp } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "email-otp-test-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");

const PASSWORD = "correct horse battery staple";
const SAME_ANSWER = { success: true };

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
const mailer = createMemoryMailer();
const http = authHttp(() => auth, BASE_URL);
let emailCounter = 0;

/** A fresh address per test, so tests sharing the file's database don't clash. */
function newEmail() {
  emailCounter += 1;
  return `otp-${emailCounter}@example.test`;
}

/** Signs up with a password; `verified` marks the email verified directly. */
async function createUser(
  email: string,
  { name = "Test Person", verified = true } = {},
) {
  if (verified) {
    await createVerifiedUser(http, db, { name, email, password: PASSWORD });
  } else {
    await auth.api.signUpEmail({ body: { name, email, password: PASSWORD } });
  }
  mailer.clear();
}

/** Asks for a sign-in code the way the sign-in form does. */
function requestCode(email: string, ip?: string) {
  return http.post(
    "/email-otp/send-verification-otp",
    { email, type: "sign-in" },
    { ip },
  );
}

/** Signs in with a code the way the code step does. */
function signIn(email: string, otp: string, ip?: string) {
  return http.post("/sign-in/email-otp", { email, otp }, { ip });
}

/** A code of the right shape that is not `code`. */
function wrongCode(code: string) {
  return code === "000000" ? "111111" : "000000";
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

describe("email OTP config", () => {
  it("signs in existing accounts only, with short-lived, hashed, 6-digit codes and 3 tries", async () => {
    const { options } = await auth.$context;
    const plugin = options.plugins?.find(({ id }) => id === "email-otp");

    expect(plugin && "options" in plugin ? plugin.options : null).toMatchObject(
      {
        otpLength: EMAIL_OTP_LENGTH,
        expiresIn: EMAIL_OTP_TTL_SECONDS,
        allowedAttempts: EMAIL_OTP_ALLOWED_ATTEMPTS,
        disableSignUp: true,
        storeOTP: "hashed",
        sendVerificationOnSignUp: false,
        overrideDefaultEmailVerification: false,
      },
    );
    expect(EMAIL_OTP_LENGTH).toBe(6);
    expect(EMAIL_OTP_TTL_SECONDS).toBe(300);
    expect(EMAIL_OTP_ALLOWED_ATTEMPTS).toBe(3);
  });

  it("keeps sign-up verification on links", async () => {
    const email = newEmail();

    await auth.api.signUpEmail({
      body: { name: "New", email, password: PASSWORD },
    });

    const message = mailer.latest(email)!;
    expect(message.text).toContain("/api/auth/verify-email?token=");
    expect(message.text).not.toMatch(/^\d{6}$/m);
  });

  it.each(EMAIL_OTP_DISABLED_PATHS)(
    "turns off %s (only sign-in codes are on)",
    async (path) => {
      const email = newEmail();
      await createUser(email);

      const response = await http.post(path, {
        email,
        newEmail: newEmail(),
        otp: "123456",
        type: "email-verification",
        password: `${PASSWORD}!`,
      });

      expect(response.status).toBe(404);
      expect(mailer.messages).toHaveLength(0);
    },
  );
});

describe("asking for a code", () => {
  it("sends exactly one email, to the user, with a 6-digit code", async () => {
    const email = newEmail();
    await createUser(email, { name: "Ada" });

    const response = await requestCode(email);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(SAME_ANSWER);
    expect(mailer.messages).toHaveLength(1);
    const [message] = mailer.messages;
    expect(message.to).toBe(email);
    expect(message.subject).toBe("Your Gatehouse sign-in code");
    expect(message.text).toContain("Hi Ada,");
    expect(message.text).toContain("works once, for 5 minutes");
    expect(codeSentTo(mailer, email)).toMatch(/^\d{6}$/);
    expect(message.subject).not.toContain(codeSentTo(mailer, email));
  });

  it("answers an unknown email exactly the same, sends nothing and creates no account", async () => {
    const known = newEmail();
    await createUser(known);

    const knownResponse = await requestCode(known);
    mailer.clear();
    const unknown = "nobody-here-otp@example.test";
    const unknownResponse = await requestCode(unknown);

    expect(unknownResponse.status).toBe(knownResponse.status);
    expect(await unknownResponse.json()).toEqual(await knownResponse.json());
    expect(mailer.messages).toHaveLength(0);
    const rows = await db.select().from(user).where(eq(user.email, unknown));
    expect(rows).toHaveLength(0);
    const codes = await db
      .select()
      .from(verification)
      .where(eq(verification.identifier, `sign-in-otp-${unknown}`));
    expect(codes).toHaveLength(0);
  });

  it("answers the same for an account with two-factor on, and sends no code", async () => {
    const email = newEmail();
    await createUser(email);
    await db
      .update(user)
      .set({ twoFactorEnabled: true })
      .where(eq(user.email, email));

    const response = await requestCode(email);

    expect(await response.json()).toEqual(SAME_ANSWER);
    expect(mailer.messages).toHaveLength(1);
    const message = mailer.latest(email)!;
    expect(message.subject).toBe("Sign in to Gatehouse with your password");
    expect(message.text).toContain("two-factor authentication");
    expect(message.text).not.toMatch(/\d{6}/);
    expect(message.text).toContain(`${BASE_URL}/sign-in`);
  });

  it("answers the same for a banned account, and sends nothing", async () => {
    const email = newEmail();
    await createUser(email);
    await db.update(user).set({ banned: true }).where(eq(user.email, email));

    const response = await requestCode(email);

    expect(await response.json()).toEqual(SAME_ANSWER);
    expect(mailer.messages).toHaveLength(0);
  });

  it("sends a code again once a ban has expired", async () => {
    const email = newEmail();
    await createUser(email);
    await db
      .update(user)
      .set({ banned: true, banExpires: new Date(Date.now() - 1000) })
      .where(eq(user.email, email));

    await requestCode(email);

    expect(mailer.messages).toHaveLength(1);
  });

  it.each(["email-verification", "forget-password", "change-email"])(
    "refuses a %s code and sends nothing",
    async (type) => {
      const email = newEmail();
      await createUser(email);

      const response = await http.post("/email-otp/send-verification-otp", {
        email,
        type,
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code: "INVALID_OTP_TYPE",
      });
      expect(mailer.messages).toHaveLength(0);
    },
  );

  it("answers without waiting for the mailer", async () => {
    const stuck = createAuth(db, {
      mailer: { send: () => new Promise<void>(() => {}) },
    });
    const email = newEmail();
    await createUser(email);

    const result = await stuck.api.sendVerificationOTP({
      body: { email, type: "sign-in" },
      headers: new Headers(),
    });

    expect(result).toEqual(SAME_ANSWER);
  });

  it("stores only a hash of the code", async () => {
    const email = newEmail();
    await createUser(email);

    await requestCode(email);

    const code = codeSentTo(mailer, email);
    const rows = await db
      .select()
      .from(verification)
      .where(eq(verification.identifier, `sign-in-otp-${email}`));
    expect(rows).toHaveLength(1);
    expect(rows[0].value).not.toContain(code);
  });

  it("replaces the previous code when asked again", async () => {
    const email = newEmail();
    await createUser(email);
    await requestCode(email);
    const first = codeSentTo(mailer, email);
    await requestCode(email);
    const second = codeSentTo(mailer, email);
    // A 1-in-a-million clash would make this test meaningless, not wrong.
    if (first === second) return;

    const old = await signIn(email, first);

    expect(old.status).toBe(400);
    expect(sessionCookieFrom(old)).toBeNull();
    expect((await signIn(email, second)).status).toBe(200);
  });

  it("escapes the user's name in the HTML part", async () => {
    const email = newEmail();
    await createUser(email, { name: '<img src=x onerror="alert(1)">' });

    await requestCode(email);

    const message = mailer.latest(email)!;
    expect(message.html).not.toContain("<img");
    expect(message.html).toContain("&lt;img src=x onerror=&quot;alert(1)");
  });
});

describe("signing in with a code", () => {
  it("signs the user in once", async () => {
    const email = newEmail();
    await createUser(email);
    await requestCode(email);
    const code = codeSentTo(mailer, email);

    const response = await signIn(email, code);

    expect(response.status).toBe(200);
    const cookie = sessionCookieFrom(response);
    expect(cookie).not.toBeNull();
    const current = await auth.api.getSession({
      headers: new Headers({ cookie: cookie! }),
    });
    expect(current?.user.email).toBe(email);
    expect(await sessionCount(email)).toBe(1);
  });

  it("does not accept the same code twice", async () => {
    const email = newEmail();
    await createUser(email);
    await requestCode(email);
    const code = codeSentTo(mailer, email);

    const first = await signIn(email, code);
    const second = await signIn(email, code);

    expect(first.status).toBe(200);
    expect(second.status).toBe(400);
    expect(await second.json()).toMatchObject({ code: "INVALID_OTP" });
    expect(sessionCookieFrom(second)).toBeNull();
    expect(await sessionCount(email)).toBe(1);
  });

  it("accepts the address in any case, as it was typed", async () => {
    const email = newEmail();
    await createUser(email);
    await requestCode(email.toUpperCase());

    const response = await signIn(
      email.toUpperCase(),
      codeSentTo(mailer, email),
    );

    expect(response.status).toBe(200);
  });

  it("refuses a wrong code", async () => {
    const email = newEmail();
    await createUser(email);
    await requestCode(email);
    const code = codeSentTo(mailer, email);

    const response = await signIn(email, wrongCode(code));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_OTP" });
    expect(sessionCookieFrom(response)).toBeNull();
    expect(await sessionCount(email)).toBe(0);
  });

  it("still takes the right code after fewer than 3 wrong ones", async () => {
    const email = newEmail();
    await createUser(email);
    await requestCode(email);
    const code = codeSentTo(mailer, email);

    for (let i = 0; i < EMAIL_OTP_ALLOWED_ATTEMPTS - 1; i++) {
      expect((await signIn(email, wrongCode(code))).status).toBe(400);
    }
    const response = await signIn(email, code);

    expect(response.status).toBe(200);
  });

  it("locks the code after 3 wrong ones, even for the right code", async () => {
    const email = newEmail();
    await createUser(email);
    await requestCode(email);
    const code = codeSentTo(mailer, email);

    for (let i = 0; i < EMAIL_OTP_ALLOWED_ATTEMPTS; i++) {
      expect((await signIn(email, wrongCode(code))).status).toBe(400);
    }
    const locked = await signIn(email, code);

    expect(locked.status).toBe(403);
    expect(await locked.json()).toMatchObject({ code: "TOO_MANY_ATTEMPTS" });
    expect(sessionCookieFrom(locked)).toBeNull();
    expect(await sessionCount(email)).toBe(0);
    // The locked code is gone; only a new one works.
    expect((await signIn(email, code)).status).toBe(400);
    await requestCode(email);
    expect((await signIn(email, codeSentTo(mailer, email))).status).toBe(200);
  });

  it("still works just before it expires", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date() });
    const email = newEmail();
    await createUser(email);
    await requestCode(email);

    vi.setSystemTime(Date.now() + (EMAIL_OTP_TTL_SECONDS - 5) * 1000);
    const response = await signIn(email, codeSentTo(mailer, email));

    expect(sessionCookieFrom(response)).not.toBeNull();
  });

  it("is refused after 5 minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date() });
    const email = newEmail();
    await createUser(email);
    await requestCode(email);

    vi.setSystemTime(Date.now() + (EMAIL_OTP_TTL_SECONDS + 1) * 1000);
    const response = await signIn(email, codeSentTo(mailer, email));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "OTP_EXPIRED" });
    expect(sessionCookieFrom(response)).toBeNull();
    expect(await sessionCount(email)).toBe(0);
  });

  it("answers an unknown email like a wrong code, and creates no account", async () => {
    const unknown = "nobody-signs-in@example.test";

    const response = await signIn(unknown, "123456");

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_OTP" });
    const rows = await db.select().from(user).where(eq(user.email, unknown));
    expect(rows).toHaveLength(0);
  });

  it("does not sign in an account that turned on two-factor after the code was sent", async () => {
    const email = newEmail();
    await createUser(email);
    await requestCode(email);
    await db
      .update(user)
      .set({ twoFactorEnabled: true })
      .where(eq(user.email, email));

    const response = await signIn(email, codeSentTo(mailer, email));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "TWO_FACTOR_REQUIRED",
    });
    expect(sessionCookieFrom(response)).toBeNull();
    expect(await sessionCount(email)).toBe(0);
  });

  it("does not sign in a two-factor account even with a correct code", async () => {
    // The app never emails such a code; make one on the server to prove
    // that the guard, not only the mailer, keeps the account safe.
    const email = newEmail();
    await createUser(email);
    await db
      .update(user)
      .set({ twoFactorEnabled: true })
      .where(eq(user.email, email));
    const code = await auth.api.createVerificationOTP({
      body: { email, type: "sign-in" },
    });

    const response = await signIn(email, code);

    expect(response.status).toBe(403);
    expect(sessionCookieFrom(response)).toBeNull();
    expect(await sessionCount(email)).toBe(0);
  });

  it("does not sign in an account banned after the code was sent", async () => {
    const email = newEmail();
    await createUser(email);
    await requestCode(email);
    await db.update(user).set({ banned: true }).where(eq(user.email, email));

    const response = await signIn(email, codeSentTo(mailer, email));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "BANNED_USER" });
    expect(sessionCookieFrom(response)).toBeNull();
    expect(await sessionCount(email)).toBe(0);
  });

  it("verifies an unverified account and drops the password set before that", async () => {
    // Someone could sign up with another person's address and a password of
    // their own; the inbox owner entering a code must not inherit it.
    const email = newEmail();
    await createUser(email, { verified: false });
    await requestCode(email);

    const response = await signIn(email, codeSentTo(mailer, email));

    expect(sessionCookieFrom(response)).not.toBeNull();
    const [row] = await db.select().from(user).where(eq(user.email, email));
    expect(row.emailVerified).toBe(true);
    const accounts = await db
      .select()
      .from(account)
      .where(eq(account.userId, row.id));
    expect(accounts.filter((a) => a.providerId === "credential")).toEqual([]);
  });

  it("keeps the password of a verified account", async () => {
    const email = newEmail();
    await createUser(email);
    await requestCode(email);

    await signIn(email, codeSentTo(mailer, email));

    const result = await auth.api.signInEmail({
      body: { email, password: PASSWORD },
    });
    expect(result.user.email).toBe(email);
  });
});

describe("rate limits", () => {
  it("stops sending codes after 3 requests in 10 minutes from one IP", async () => {
    const email = newEmail();
    await createUser(email);
    const ip = nextTestClientIp();
    const { max } = authRateLimitRules["/email-otp/send-verification-otp"];
    expect(max).toBe(3);

    for (let i = 0; i < max; i++) {
      expect((await requestCode(email, ip)).status).toBe(200);
    }
    expect(mailer.messages).toHaveLength(max);
    const blocked = await requestCode(email, ip);

    expect(blocked.status).toBe(429);
    expect(mailer.messages).toHaveLength(max);
  });

  it("stops checking codes after 3 tries a minute from one IP, even the right one", async () => {
    const email = newEmail();
    await createUser(email);
    await requestCode(email);
    const code = codeSentTo(mailer, email);
    const ip = nextTestClientIp();
    const { max } = authRateLimitRules["/sign-in/email-otp"];
    expect(max).toBe(3);

    // Wrong codes for another address use up the limit without touching
    // this one's code.
    for (let i = 0; i < max; i++) {
      expect(
        (await signIn("someone-else@example.test", "000000", ip)).status,
      ).toBe(400);
    }
    const blocked = await signIn(email, code, ip);

    expect(blocked.status).toBe(429);
    expect(sessionCookieFrom(blocked)).toBeNull();
    // The code itself was not spent by the refused request.
    expect((await signIn(email, code)).status).toBe(200);
  });
});
