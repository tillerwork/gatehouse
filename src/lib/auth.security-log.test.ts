import { asc, eq, sql } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  authHttp,
  codeSentTo,
  createVerifiedUser,
  linkSentTo,
} from "@/lib/auth-http-test-utils";
import {
  account,
  securityEvent,
  session,
  twoFactor,
  user,
} from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";
import { PASSKEY_PATHS } from "@/lib/passkey";
import {
  createTestAuthenticator,
  type AuthenticationOptions,
  type RegistrationOptions,
} from "@/lib/passkey-test-utils";
import { SECURITY_LOG_LIMIT } from "@/lib/security-log";
import { SECURITY_EVENTS_PATH } from "@/lib/security-log-plugin";
import { nextTestClientIp } from "@/lib/test-client-ip";
import {
  secretFromTotpURI,
  totpCode,
  wrongTotpCode,
} from "@/lib/totp-test-utils";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves the security activity log end to end, through real HTTP requests to
 * the auth handler on a PGlite database: every event type is recorded once
 * with the right type, nothing secret is stored, a user only ever reads their
 * own events, recording cannot break a request, and the events go with the
 * account. GitHub is answered by a stubbed `fetch`; email goes to the memory
 * mailer.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "security-log-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");
vi.stubEnv("GITHUB_CLIENT_ID", "test-github-client-id");
vi.stubEnv("GITHUB_CLIENT_SECRET", "test-github-client-secret");
vi.stubEnv("GOOGLE_CLIENT_ID", "");
vi.stubEnv("GOOGLE_CLIENT_SECRET", "");

const { createAuth } = await import("./auth");

const PASSWORD = "correct horse battery staple";
const NEW_PASSWORD = "a different long passphrase";
const FIREFOX_ON_WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
const mailer = createMemoryMailer();
const http = authHttp(() => auth, BASE_URL);
let counter = 0;

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db, { mailer });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

/** The cookies a browser would hold, applied from `Set-Cookie` in order. */
class CookieJar {
  private readonly cookies = new Map<string, string>();

  apply(response: Response) {
    for (const header of response.headers.getSetCookie()) {
      const [pair, ...attributes] = header.split(";").map((p) => p.trim());
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      const expired = attributes.some((a) => /^max-age=0$/i.test(a));
      if (expired || !value) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  values() {
    return [...this.cookies.values()];
  }

  header() {
    return [...this.cookies].map(([n, v]) => `${n}=${v}`).join("; ");
  }
}

type RequestOptions = { ip?: string; userAgent?: string };

/** Sends a request from the app's own origin, as the browser client does. */
async function send(
  method: "GET" | "POST",
  path: string,
  jar: CookieJar,
  body?: unknown,
  { ip = nextTestClientIp(), userAgent }: RequestOptions = {},
) {
  const url = path.startsWith("http") ? path : `${BASE_URL}/api/auth${path}`;
  const response = await auth.handler(
    new Request(url, {
      method,
      headers: {
        origin: BASE_URL,
        "x-forwarded-for": ip,
        cookie: jar.header(),
        ...(userAgent ? { "user-agent": userAgent } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  jar.apply(response);
  return response;
}

const post = (
  path: string,
  jar: CookieJar,
  body: unknown,
  options?: RequestOptions,
) => send("POST", path, jar, body, options);
const get = (path: string, jar: CookieJar, options?: RequestOptions) =>
  send("GET", path, jar, undefined, options);

function newEmail(label = "log") {
  counter += 1;
  return `${label}-${counter}@example.test`;
}

/** A new verified email/password user (not signed in). */
function createUser(email = newEmail()) {
  return createVerifiedUser(http, db, {
    name: "Log User",
    email,
    password: PASSWORD,
  });
}

async function signIn(
  email: string,
  options?: RequestOptions,
  password = PASSWORD,
) {
  const jar = new CookieJar();
  const response = await post(
    "/sign-in/email",
    jar,
    { email, password },
    options,
  );
  return { jar, response };
}

/** A new user, signed in once. Their log then holds that one sign-in. */
async function signedInUser() {
  const created = await createUser();
  const { jar, response } = await signIn(created.email);
  expect(response.status).toBe(200);
  return { ...created, jar };
}

/** The user's events, oldest first. */
async function eventsOf(userId: string) {
  return db
    .select()
    .from(securityEvent)
    .where(eq(securityEvent.userId, userId))
    .orderBy(asc(securityEvent.createdAt));
}

/** The user's events as `type` or `type:detail`, oldest first. */
async function typesOf(userId: string) {
  return (await eventsOf(userId)).map((event) =>
    event.detail ? `${event.type}:${event.detail}` : event.type,
  );
}

/** Starts two-factor setup for the user in `jar`. */
async function startTwoFactor(jar: CookieJar) {
  const response = await post("/two-factor/enable", jar, {
    password: PASSWORD,
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    totpURI: string;
    backupCodes: string[];
  };
  return { ...body, secret: secretFromTotpURI(body.totpURI) };
}

/** A user with two-factor on, signed out, with their secret and codes. */
async function twoFactorUser() {
  const owner = await signedInUser();
  const setup = await startTwoFactor(owner.jar);
  const verified = await post("/two-factor/verify-totp", owner.jar, {
    code: totpCode(setup.secret),
  });
  expect(verified.status).toBe(200);
  return { ...owner, ...setup };
}

/**
 * Answers GitHub's token, profile and email endpoints for `profile`, the way
 * GitHub would, so the OAuth callback runs without the network.
 */
function stubGitHub(profile: { id: number; email: string }) {
  const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    const json = (data: unknown) =>
      new Response(JSON.stringify(data), {
        headers: { "content-type": "application/json" },
      });
    if (url.startsWith("https://github.com/login/oauth/access_token")) {
      return json({
        access_token: "gho_stubbed_access_token",
        token_type: "bearer",
        scope: "read:user,user:email",
      });
    }
    if (url === "https://api.github.com/user") {
      return json({
        id: profile.id,
        login: `octo-${profile.id}`,
        name: "Octo Cat",
        email: profile.email,
        avatar_url: "https://avatars.example.test/octo.png",
      });
    }
    if (url === "https://api.github.com/user/emails") {
      return json([{ email: profile.email, primary: true, verified: true }]);
    }
    throw new Error(`unexpected fetch to ${url}`);
  });
  vi.stubGlobal("fetch", fetchStub);
  return fetchStub;
}

/** Follows the GitHub authorize URL back to the callback with a code. */
async function githubCallback(jar: CookieJar, authorizeURL: string) {
  const state = new URL(authorizeURL).searchParams.get("state");
  return get(`/callback/github?code=stubbed-code&state=${state}`, jar);
}

describe("sign-in events", () => {
  it("records an email and password sign-in once, with the IP and device", async () => {
    const { email, id } = await createUser();

    const { response } = await signIn(email, {
      ip: "203.0.113.7",
      userAgent: FIREFOX_ON_WINDOWS,
    });

    expect(response.status).toBe(200);
    const events = await eventsOf(id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "sign_in",
      detail: "password",
      ipAddress: "203.0.113.7",
      device: "Firefox on Windows",
    });
    expect(events[0].createdAt).toBeInstanceOf(Date);
  });

  it("records nothing for a wrong password", async () => {
    const { email, id } = await createUser();

    const { response } = await signIn(email, {}, "not the password at all");

    expect(response.status).toBe(401);
    expect(await eventsOf(id)).toHaveLength(0);
  });

  it("records a username sign-in", async () => {
    const { jar, id } = await signedInUser();
    const username = `logger${counter}`;
    const updated = await post("/update-user", jar, { username });
    expect(updated.status).toBe(200);

    const response = await post("/sign-in/username", new CookieJar(), {
      username,
      password: PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(await typesOf(id)).toEqual(["sign_in:password", "sign_in:username"]);
  });

  it("records a magic link sign-in once the link is opened", async () => {
    const { email, id } = await createUser();
    const jar = new CookieJar();
    await post("/sign-in/magic-link", jar, {
      email,
      callbackURL: "/dashboard",
    });
    expect(await eventsOf(id)).toHaveLength(0);

    const response = await get(linkSentTo(mailer, email).toString(), jar);

    expect(response.status).toBe(302);
    expect(await typesOf(id)).toEqual(["sign_in:magic-link"]);
  });

  it("records nothing for a magic link that does not work", async () => {
    const before = await db.select().from(securityEvent);

    const response = await get(
      "/magic-link/verify?token=made-up&callbackURL=/dashboard",
      new CookieJar(),
    );

    expect(response.status).toBe(302);
    expect(await db.select().from(securityEvent)).toHaveLength(before.length);
  });

  it("records an emailed code sign-in once the code is entered", async () => {
    const { email, id } = await createUser();
    const jar = new CookieJar();
    await post("/email-otp/send-verification-otp", jar, {
      email,
      type: "sign-in",
    });
    expect(await eventsOf(id)).toHaveLength(0);

    const response = await post("/sign-in/email-otp", jar, {
      email,
      otp: codeSentTo(mailer, email),
    });

    expect(response.status).toBe(200);
    expect(await typesOf(id)).toEqual(["sign_in:email-otp"]);
  });

  it("records nothing for a wrong code", async () => {
    const { email, id } = await createUser();
    await post("/email-otp/send-verification-otp", new CookieJar(), {
      email,
      type: "sign-in",
    });
    const code = codeSentTo(mailer, email);

    const response = await post("/sign-in/email-otp", new CookieJar(), {
      email,
      otp: code === "000000" ? "111111" : "000000",
    });

    expect(response.status).toBe(400);
    expect(await eventsOf(id)).toHaveLength(0);
  });

  it("records a passkey sign-in", async () => {
    const owner = await signedInUser();
    const authenticator = createTestAuthenticator(BASE_URL);
    const options = await get(
      `${PASSKEY_PATHS.registerOptions}?name=Laptop`,
      owner.jar,
    );
    const registered = await post(PASSKEY_PATHS.verifyRegistration, owner.jar, {
      response: authenticator.register(
        (await options.json()) as RegistrationOptions,
      ),
      name: "Laptop",
    });
    expect(registered.status).toBe(200);

    const jar = new CookieJar();
    const challenge = await get(PASSKEY_PATHS.authenticateOptions, jar);
    const response = await post(PASSKEY_PATHS.verifyAuthentication, jar, {
      response: authenticator.authenticate(
        (await challenge.json()) as AuthenticationOptions,
      ),
    });

    expect(response.status).toBe(200);
    expect(await typesOf(owner.id)).toEqual([
      "sign_in:password",
      "sign_in:passkey",
    ]);
  });

  it("records a GitHub sign-in with the provider, and no linked account for a new user", async () => {
    const email = newEmail("github");
    stubGitHub({ id: 9000 + counter, email });
    const jar = new CookieJar();
    const started = await post("/sign-in/social", jar, {
      provider: "github",
      callbackURL: "/dashboard",
    });
    const { url } = (await started.json()) as { url: string };

    const response = await githubCallback(jar, url);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/dashboard");
    const [row] = await db.select().from(user).where(eq(user.email, email));
    expect(await typesOf(row.id)).toEqual(["sign_in:github"]);
  });
});

describe("sign-out", () => {
  it("records a sign-out for the user who signed out", async () => {
    const { jar, id } = await signedInUser();

    const response = await post("/sign-out", jar, {});

    expect(response.status).toBe(200);
    expect(await typesOf(id)).toEqual(["sign_in:password", "sign_out"]);
  });

  it("records nothing for a signed-out request", async () => {
    const before = await db.select().from(securityEvent);

    const response = await post("/sign-out", new CookieJar(), {});

    expect(response.status).toBe(200);
    expect(await db.select().from(securityEvent)).toHaveLength(before.length);
  });
});

describe("two-factor events", () => {
  it("records turning two-factor on once, and not as a sign-in", async () => {
    const { id } = await twoFactorUser();

    expect(await typesOf(id)).toEqual([
      "sign_in:password",
      "two_factor_enabled",
    ]);
  });

  it("records nothing for starting setup without confirming a code", async () => {
    const { jar, id } = await signedInUser();

    await startTwoFactor(jar);

    expect(await typesOf(id)).toEqual(["sign_in:password"]);
  });

  it("records the code step, not the password step, as the sign-in", async () => {
    const owner = await twoFactorUser();

    const { jar, response } = await signIn(owner.email);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ twoFactorRedirect: true });
    expect(await eventsOf(owner.id)).toHaveLength(2);

    const verified = await post("/two-factor/verify-totp", jar, {
      code: totpCode(owner.secret),
    });

    expect(verified.status).toBe(200);
    expect(await typesOf(owner.id)).toEqual([
      "sign_in:password",
      "two_factor_enabled",
      "sign_in:two-factor",
    ]);
  });

  it("records each wrong code at sign-in for the account it was for", async () => {
    const owner = await twoFactorUser();
    const { jar } = await signIn(owner.email);

    const wrong = await post("/two-factor/verify-totp", jar, {
      code: wrongTotpCode(owner.secret),
    });
    const wrongBackup = await post("/two-factor/verify-backup-code", jar, {
      code: "not-a-backup-code",
    });

    expect(wrong.status).toBe(401);
    expect(wrongBackup.status).toBe(401);
    expect(await typesOf(owner.id)).toEqual([
      "sign_in:password",
      "two_factor_enabled",
      "two_factor_failed",
      "two_factor_failed",
    ]);
  });

  it("records a wrong code from a signed-in user turning two-factor on", async () => {
    const { jar, id } = await signedInUser();
    const setup = await startTwoFactor(jar);

    const response = await post("/two-factor/verify-totp", jar, {
      code: wrongTotpCode(setup.secret),
    });

    expect(response.status).toBe(401);
    expect(await typesOf(id)).toEqual([
      "sign_in:password",
      "two_factor_failed",
    ]);
  });

  it("records nothing for a code with no challenge or session behind it", async () => {
    const before = await db.select().from(securityEvent);

    const response = await post("/two-factor/verify-totp", new CookieJar(), {
      code: "123456",
    });

    expect(response.status).toBe(401);
    expect(await db.select().from(securityEvent)).toHaveLength(before.length);
  });

  it("records a backup code sign-in", async () => {
    const owner = await twoFactorUser();
    const { jar } = await signIn(owner.email);

    const response = await post("/two-factor/verify-backup-code", jar, {
      code: owner.backupCodes[0],
    });

    expect(response.status).toBe(200);
    expect((await typesOf(owner.id)).at(-1)).toBe("sign_in:backup-code");
  });

  it("records new backup codes and turning two-factor off", async () => {
    const owner = await twoFactorUser();
    const { jar } = await signIn(owner.email);
    await post("/two-factor/verify-totp", jar, {
      code: totpCode(owner.secret),
    });

    const codes = await post("/two-factor/generate-backup-codes", jar, {
      password: PASSWORD,
    });
    const off = await post("/two-factor/disable", jar, { password: PASSWORD });

    expect(codes.status).toBe(200);
    expect(off.status).toBe(200);
    expect(await typesOf(owner.id)).toEqual([
      "sign_in:password",
      "two_factor_enabled",
      "sign_in:two-factor",
      "backup_codes_generated",
      "two_factor_disabled",
    ]);
  });

  it("records nothing when turning two-factor off fails", async () => {
    const owner = await twoFactorUser();
    const { jar } = await signIn(owner.email);
    await post("/two-factor/verify-totp", jar, {
      code: totpCode(owner.secret),
    });

    const response = await post("/two-factor/disable", jar, {
      password: "not the password at all",
    });

    expect(response.status).toBe(400);
    expect(await typesOf(owner.id)).not.toContain("two_factor_disabled");
  });
});

describe("password and email events", () => {
  it("records a password change, and not the new session it makes as a sign-in", async () => {
    const { jar, id } = await signedInUser();

    const response = await post("/change-password", jar, {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      revokeOtherSessions: true,
    });

    expect(response.status).toBe(200);
    expect(await typesOf(id)).toEqual(["sign_in:password", "password_changed"]);
  });

  it("records nothing for a wrong current password", async () => {
    const { jar, id } = await signedInUser();

    const response = await post("/change-password", jar, {
      currentPassword: "not the password at all",
      newPassword: NEW_PASSWORD,
    });

    expect(response.status).toBe(400);
    expect(await typesOf(id)).toEqual(["sign_in:password"]);
  });

  it("records a password reset for the account the link was for", async () => {
    const { email, id } = await createUser();
    await auth.api.requestPasswordReset({
      body: { email, redirectTo: "/reset-password" },
    });
    const token = linkSentTo(mailer, email).pathname.split("/").at(-1);

    const response = await post("/reset-password", new CookieJar(), {
      token,
      newPassword: NEW_PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(await typesOf(id)).toEqual(["password_reset"]);
  });

  it("records nothing for a reset with a made-up token", async () => {
    const before = await db.select().from(securityEvent);

    const response = await post("/reset-password", new CookieJar(), {
      token: "made-up-token",
      newPassword: NEW_PASSWORD,
    });

    expect(response.status).toBe(400);
    expect(await db.select().from(securityEvent)).toHaveLength(before.length);
  });

  it("records an email change once the link is opened, and not again for a reused link", async () => {
    const { jar, id } = await signedInUser();
    const newAddress = newEmail("changed");
    const requested = await post("/change-email", jar, {
      newEmail: newAddress,
      callbackURL: "/settings/profile?email=changed",
    });
    expect(requested.status).toBe(200);
    expect(await typesOf(id)).toEqual(["sign_in:password"]);
    const link = linkSentTo(mailer, newAddress);

    const opened = await get(link.toString(), jar);
    const reused = await get(link.toString(), jar);

    expect(opened.status).toBe(302);
    expect(reused.headers.get("location")).toContain("error=");
    expect(await typesOf(id)).toEqual(["sign_in:password", "email_changed"]);
  });

  it("records nothing for a sign-up verification link", async () => {
    const email = newEmail("verify");
    await auth.api.signUpEmail({
      body: { name: "New User", email, password: PASSWORD },
    });
    const [row] = await db.select().from(user).where(eq(user.email, email));

    const response = await get(
      linkSentTo(mailer, email).toString(),
      new CookieJar(),
    );

    expect(response.status).toBe(302);
    expect(await eventsOf(row.id)).toHaveLength(0);
  });
});

describe("session events", () => {
  it("records ending one session, the other sessions, and every session", async () => {
    const { email, jar, id } = await signedInUser();
    const second = await signIn(email);
    await signIn(email);
    const list = await get("/list-sessions", jar);
    const sessions = (await list.json()) as { token: string }[];
    const other = sessions.find(
      (item) => !jar.values().some((value) => value.startsWith(item.token)),
    )!;

    const one = await post("/revoke-session", jar, { token: other.token });
    const others = await post("/revoke-other-sessions", jar, {});
    const all = await post("/revoke-sessions", second.jar, {});

    expect(one.status).toBe(200);
    expect(others.status).toBe(200);
    // The second browser's session was ended above: nothing to record.
    expect(all.status).toBe(401);
    const everywhere = await post("/revoke-sessions", jar, {});
    expect(everywhere.status).toBe(200);
    expect(await typesOf(id)).toEqual([
      "sign_in:password",
      "sign_in:password",
      "sign_in:password",
      "session_revoked:one",
      "session_revoked:others",
      "session_revoked:all",
    ]);
  });
});

describe("linked accounts", () => {
  it("records linking GitHub and unlinking it again", async () => {
    const { email, jar, id } = await signedInUser();
    stubGitHub({ id: 7000 + counter, email });
    const started = await post("/link-social", jar, {
      provider: "github",
      callbackURL: "/settings/accounts",
    });
    const { url } = (await started.json()) as { url: string };

    const linked = await githubCallback(jar, url);

    expect(linked.status).toBe(302);
    expect(linked.headers.get("location")).toBe("/settings/accounts");
    expect(await typesOf(id)).toEqual([
      "sign_in:password",
      "account_linked:github",
    ]);

    const [github] = await db
      .select()
      .from(account)
      .where(eq(account.userId, id))
      .then((rows) => rows.filter((row) => row.providerId === "github"));
    const unlinked = await post("/unlink-account", jar, {
      accountId: github.id,
    });

    expect(unlinked.status).toBe(200);
    expect(await typesOf(id)).toEqual([
      "sign_in:password",
      "account_linked:github",
      "account_unlinked:github",
    ]);
  });

  it("records nothing when unlinking is refused", async () => {
    const { jar, id } = await signedInUser();
    const [credential] = await db
      .select()
      .from(account)
      .where(eq(account.userId, id));

    const response = await post("/unlink-account", jar, {
      accountId: credential.id,
    });

    expect(response.status).toBe(400);
    expect(await typesOf(id)).toEqual(["sign_in:password"]);
  });
});

describe("what is stored", () => {
  it("never stores a password, code, token or cookie", async () => {
    const owner = await twoFactorUser();
    const { jar } = await signIn(owner.email);
    await post("/two-factor/verify-totp", jar, {
      code: wrongTotpCode(owner.secret),
    });
    await post("/two-factor/verify-backup-code", jar, {
      code: owner.backupCodes[1],
    });
    await post("/change-password", jar, {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
    });
    await auth.api.requestPasswordReset({
      body: { email: owner.email, redirectTo: "/reset-password" },
    });
    const resetToken = linkSentTo(mailer, owner.email)
      .pathname.split("/")
      .at(-1)!;
    await post("/reset-password", new CookieJar(), {
      token: resetToken,
      newPassword: PASSWORD,
    });

    const stored = JSON.stringify(await eventsOf(owner.id));
    const [factor] = await db
      .select()
      .from(twoFactor)
      .where(eq(twoFactor.userId, owner.id));
    const tokens = (
      await db.select().from(session).where(eq(session.userId, owner.id))
    ).map((row) => row.token);
    const secrets = [
      PASSWORD,
      NEW_PASSWORD,
      owner.email,
      totpCode(owner.secret),
      owner.secret.toString("hex"),
      owner.totpURI,
      factor?.secret,
      ...owner.backupCodes,
      resetToken,
      ...tokens,
      ...jar.values(),
    ].filter((value): value is string => Boolean(value));
    expect(await typesOf(owner.id)).toEqual([
      "sign_in:password",
      "two_factor_enabled",
      "two_factor_failed",
      "sign_in:backup-code",
      "password_changed",
      "password_reset",
    ]);
    for (const secret of secrets) expect(stored).not.toContain(secret);
    const columns = Object.keys((await eventsOf(owner.id))[0]).sort();
    expect(columns).toEqual([
      "createdAt",
      "detail",
      "device",
      "id",
      "ipAddress",
      "type",
      "userId",
    ]);
  });

  it("keeps a chain of forwarded addresses out of the IP column", async () => {
    const { email, id } = await createUser();

    await signIn(email, { ip: "198.51.100.1, 10.0.0.1" });

    const [event] = await eventsOf(id);
    expect(event.ipAddress ?? null).toBeNull();
  });
});

describe("reading the log", () => {
  it("refuses a signed-out request", async () => {
    const response = await get(SECURITY_EVENTS_PATH, new CookieJar());

    expect(response.status).toBe(401);
  });

  it("returns only the user's own events, newest first, at most the limit", async () => {
    const reader = await signedInUser();
    const other = await signedInUser();
    const start = Date.now() - 1_000_000;
    await db.insert(securityEvent).values(
      Array.from({ length: SECURITY_LOG_LIMIT + 10 }, (_, i) => ({
        id: crypto.randomUUID(),
        userId: reader.id,
        type: "sign_out",
        createdAt: new Date(start + i * 1000),
      })),
    );

    const response = await get(SECURITY_EVENTS_PATH, reader.jar);

    expect(response.status).toBe(200);
    const rows = (await response.json()) as {
      id: string;
      type: string;
      createdAt: string;
    }[];
    expect(rows).toHaveLength(SECURITY_LOG_LIMIT);
    const times = rows.map((row) => new Date(row.createdAt).getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(rows[0].type).toBe("sign_in");
    const otherIds = (await eventsOf(other.id)).map((event) => event.id);
    for (const row of rows) expect(otherIds).not.toContain(row.id);
  });

  it("ignores a user id sent in the query", async () => {
    const reader = await signedInUser();
    const victim = await signedInUser();

    const response = await get(
      `${SECURITY_EVENTS_PATH}?userId=${victim.id}`,
      reader.jar,
    );

    const rows = (await response.json()) as { id: string }[];
    const victimIds = (await eventsOf(victim.id)).map((event) => event.id);
    expect(rows).toHaveLength(1);
    for (const row of rows) expect(victimIds).not.toContain(row.id);
  });
});

describe("recording never breaks a request", () => {
  it("signs in and logs only the error message when the table cannot be written", async () => {
    const { email, id } = await createUser();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await db.execute(
      sql`alter table security_event rename to security_event_away`,
    );
    try {
      const { response } = await signIn(email);

      expect(response.status).toBe(200);
    } finally {
      await db.execute(
        sql`alter table security_event_away rename to security_event`,
      );
    }
    expect(await eventsOf(id)).toHaveLength(0);
    const logged = errors.mock.calls.flat().map(String).join("\n");
    expect(logged).toContain("[security-log] could not record a sign_in event");
    expect(logged).not.toContain(PASSWORD);
    expect(logged).not.toContain(email);
  });
});

describe("deleting the account", () => {
  it("deletes the user's events with it", async () => {
    const { email, jar, id } = await signedInUser();
    await post("/sign-out", jar, {});
    const { jar: again } = await signIn(email);
    expect(await eventsOf(id)).toHaveLength(3);

    const response = await post("/delete-user", again, { password: PASSWORD });

    expect(response.status).toBe(200);
    expect(await eventsOf(id)).toHaveLength(0);
  });
});
