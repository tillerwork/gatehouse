import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { account, user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";
import { passwordPolicy } from "@/lib/password-policy";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
vi.stubEnv("BETTER_AUTH_SECRET", "email-password-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");

const GOOD_PASSWORD = "correct horse battery staple";

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
let emailCounter = 0;
const mailer = createMemoryMailer();

/** A fresh address per test, so tests sharing the file's database don't clash. */
function newEmail() {
  emailCounter += 1;
  return `person-${emailCounter}@example.test`;
}

function signUp(email: string, password: string = GOOD_PASSWORD) {
  return auth.api.signUpEmail({
    body: { name: "Test Person", email, password },
  });
}

/**
 * Marks the address verified directly in the database. Sign-in requires a
 * verified email; the verification flow itself is tested in
 * `auth.email-verification.test.ts`.
 */
async function markVerified(email: string) {
  await db
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.email, email));
}

async function signUpVerified(email: string, password: string = GOOD_PASSWORD) {
  await signUp(email, password);
  await markVerified(email);
}

function signIn(email: string, password: string) {
  return auth.api.signInEmail({ body: { email, password } });
}

async function credentialAccountFor(email: string) {
  const [found] = await db
    .select({ password: account.password, providerId: account.providerId })
    .from(account)
    .innerJoin(user, eq(account.userId, user.id))
    .where(eq(user.email, email));
  return found;
}

async function userCount(email: string) {
  const rows = await db.select().from(user).where(eq(user.email, email));
  return rows.length;
}

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db, { mailer });
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

describe("email and password config", () => {
  it("is enabled with a 12 to 128 character password length", async () => {
    const { options } = await auth.$context;

    expect(passwordPolicy).toEqual({ minLength: 12, maxLength: 128 });
    expect(options.emailAndPassword).toMatchObject({
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    });
  });
});

describe("sign-up", () => {
  it("creates the user, unverified and without a session", async () => {
    const email = newEmail();

    const result = await signUp(email);

    expect(result.token).toBeNull();
    expect(result.user).toMatchObject({
      email,
      name: "Test Person",
      emailVerified: false,
    });
    expect(await userCount(email)).toBe(1);
  });

  it("stores the password hashed, never in plain text", async () => {
    const email = newEmail();
    await signUp(email);

    const stored = await credentialAccountFor(email);
    const { password } = await auth.$context;

    expect(stored?.providerId).toBe("credential");
    expect(stored?.password).toEqual(expect.any(String));
    expect(stored?.password).not.toBe(GOOD_PASSWORD);
    expect(stored?.password).not.toContain(GOOD_PASSWORD);
    // Better Auth's scrypt format: hex salt and hex key joined by a colon.
    expect(stored?.password).toMatch(/^[0-9a-f]+:[0-9a-f]+$/);
    await expect(
      password.verify({ hash: stored!.password!, password: GOOD_PASSWORD }),
    ).resolves.toBe(true);
  });

  it("salts each hash, so equal passwords are stored differently", async () => {
    const first = newEmail();
    const second = newEmail();
    await signUp(first);
    await signUp(second);

    const a = await credentialAccountFor(first);
    const b = await credentialAccountFor(second);

    expect(a?.password).not.toBe(b?.password);
  });

  it("does not create a second account for a registered email", async () => {
    const email = newEmail();
    await signUp(email);

    const again = await signUp(email, "another long password");

    expect(again.token).toBeNull();
    expect(await userCount(email)).toBe(1);
    const stored = await credentialAccountFor(email);
    const { password } = await auth.$context;
    await expect(
      password.verify({ hash: stored!.password!, password: GOOD_PASSWORD }),
    ).resolves.toBe(true);
  });

  it("answers a duplicate sign-up like a new one, so it reveals no accounts", async () => {
    const taken = newEmail();
    await signUp(taken);

    const duplicate = await signUp(taken);
    const fresh = await signUp(newEmail());

    expect(Object.keys(duplicate).sort()).toEqual(Object.keys(fresh).sort());
    expect(Object.keys(duplicate.user).sort()).toEqual(
      Object.keys(fresh.user).sort(),
    );
    expect(duplicate.token).toBe(fresh.token);
    expect(duplicate.user.emailVerified).toBe(false);
  });

  it("treats the email case-insensitively when checking for duplicates", async () => {
    const email = newEmail();
    await signUp(email);

    await signUp(email.toUpperCase());

    expect(await userCount(email)).toBe(1);
    expect(await userCount(email.toUpperCase())).toBe(0);
  });

  it("rejects a password shorter than 12 characters", async () => {
    const email = newEmail();
    const tooShort = "a".repeat(passwordPolicy.minLength - 1);

    await expect(signUp(email, tooShort)).rejects.toMatchObject({
      statusCode: 400,
      body: { code: "PASSWORD_TOO_SHORT" },
    });
    expect(await userCount(email)).toBe(0);
  });

  it("accepts a password of exactly 12 characters", async () => {
    const email = newEmail();

    const result = await signUp(email, "b".repeat(passwordPolicy.minLength));

    expect(result.user.email).toBe(email);
  });

  it("rejects a password longer than 128 characters", async () => {
    const email = newEmail();
    const tooLong = "c".repeat(passwordPolicy.maxLength + 1);

    await expect(signUp(email, tooLong)).rejects.toMatchObject({
      statusCode: 400,
      body: { code: "PASSWORD_TOO_LONG" },
    });
    expect(await userCount(email)).toBe(0);
  });

  it("accepts a password of exactly 128 characters", async () => {
    const email = newEmail();

    const result = await signUp(email, "d".repeat(passwordPolicy.maxLength));

    expect(result.user.email).toBe(email);
  });
});

describe("sign-in", () => {
  it("signs in with the right password", async () => {
    const email = newEmail();
    await signUpVerified(email);

    const result = await signIn(email, GOOD_PASSWORD);

    expect(result.token).toEqual(expect.any(String));
    expect(result.user.email).toBe(email);
  });

  it("returns a session that getSession accepts", async () => {
    const email = newEmail();
    await signUpVerified(email);

    const { headers } = await auth.api.signInEmail({
      body: { email, password: GOOD_PASSWORD },
      returnHeaders: true,
    });
    const cookie = headers.get("set-cookie") ?? "";
    const session = await auth.api.getSession({
      headers: new Headers({ cookie: cookie.split(";")[0] }),
    });

    expect(session?.user.email).toBe(email);
  });

  it("rejects a wrong password", async () => {
    const email = newEmail();
    await signUpVerified(email);

    await expect(signIn(email, "not the right password")).rejects.toMatchObject(
      {
        statusCode: 401,
        body: { code: "INVALID_EMAIL_OR_PASSWORD" },
      },
    );
  });

  it("rejects a password over 128 characters before checking it", async () => {
    const email = newEmail();
    await signUpVerified(email);

    await expect(
      signIn(email, "e".repeat(passwordPolicy.maxLength + 1)),
    ).rejects.toMatchObject({
      statusCode: 400,
      body: { code: "PASSWORD_TOO_LONG" },
    });
  });

  it("gives an unknown email the same error as a wrong password", async () => {
    const registered = newEmail();
    await signUpVerified(registered);

    const wrongPassword = await signIn(registered, "not the right password")
      .then(() => undefined)
      .catch((error: unknown) => error);
    const unknownEmail = await signIn(
      "nobody@example.test",
      "not the right password",
    )
      .then(() => undefined)
      .catch((error: unknown) => error);

    expect(wrongPassword).toMatchObject({
      statusCode: 401,
      body: { code: "INVALID_EMAIL_OR_PASSWORD" },
    });
    expect(unknownEmail).toMatchObject({
      statusCode: 401,
      body: { code: "INVALID_EMAIL_OR_PASSWORD" },
    });
    expect((unknownEmail as { body: unknown }).body).toEqual(
      (wrongPassword as { body: unknown }).body,
    );
  });
});
