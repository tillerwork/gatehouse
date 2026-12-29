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
import { CHANGE_EMAIL_CALLBACK_URL } from "@/lib/change-email";
import { user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { VERIFICATION_TOKEN_TTL_SECONDS } from "@/lib/email-verification";
import { createMemoryMailer } from "@/lib/mail/memory";
import { authRateLimitRules } from "@/lib/rate-limit";
import { nextTestClientIp, newClientIpHeaders } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves changing the email end to end, through real HTTP requests to the
 * auth handler on a PGlite database with the memory mailer: the link goes to
 * the new address, nothing changes until it is opened, opening it changes
 * the email, and bad, reused or someone else's links are refused. An address
 * another account uses gets the same answer and no email.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "change-email-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");

const PASSWORD = "correct horse battery staple";

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
const mailer = createMemoryMailer();
let emailCounter = 0;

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

function newEmail(kind = "user") {
  emailCounter += 1;
  return `change-${kind}-${emailCounter}@example.test`;
}

/** The cookies a browser would hold, updated from each `Set-Cookie`. */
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

  header() {
    return [...this.cookies].map(([n, v]) => `${n}=${v}`).join("; ");
  }
}

/** POSTs JSON from the app's own origin, as the browser client does. */
async function post(
  path: string,
  body: unknown,
  jar?: CookieJar,
  ip = nextTestClientIp(),
) {
  const response = await auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE_URL,
        "x-forwarded-for": ip,
        ...(jar ? { cookie: jar.header() } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
  jar?.apply(response);
  return response;
}

/** Opens a link in the browser holding `jar` (if any), without following redirects. */
async function open(link: URL | string, jar?: CookieJar) {
  const response = await auth.handler(
    new Request(link, {
      redirect: "manual",
      headers: {
        ...newClientIpHeaders(),
        ...(jar ? { cookie: jar.header() } : {}),
      },
    }),
  );
  jar?.apply(response);
  return response;
}

async function signIn(email: string) {
  const jar = new CookieJar();
  const response = await post(
    "/sign-in/email",
    { email, password: PASSWORD },
    jar,
  );
  expect(response.status).toBe(200);
  return jar;
}

/** A new verified email/password user, signed in on a new browser. */
async function signedInUser(name = "Ada") {
  const email = newEmail();
  await auth.api.signUpEmail({ body: { name, email, password: PASSWORD } });
  // Sign-up's verification email is sent in the background; let it land and
  // forget it, so each test sees only the mail its own requests send.
  await vi.waitFor(() => expect(mailer.latest(email)).toBeDefined());
  mailer.clear();
  await db
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.email, email));
  const [row] = await db.select().from(user).where(eq(user.email, email));
  return { id: row.id, email, jar: await signIn(email) };
}

function changeEmail(jar: CookieJar | undefined, newEmail: string) {
  return post("/change-email", { newEmail, callbackURL: "/elsewhere" }, jar);
}

async function userRow(id: string) {
  const [row] = await db.select().from(user).where(eq(user.id, id));
  return row;
}

/** The link in the latest email sent to `email`. */
function linkSentTo(email: string): URL {
  const message = mailer.latest(email);
  if (!message) throw new Error(`no email sent to ${email}`);
  const match = message.text.match(/https?:\/\/\S+/);
  if (!match) throw new Error("no link in the email");
  return new URL(match[0]);
}

/** Where a redirect from the auth handler points, as a URL on the app. */
function locationOf(response: Response) {
  return new URL(response.headers.get("location")!, BASE_URL);
}

/** The signed-in user's email according to the session in `jar`. */
async function sessionEmail(jar: CookieJar) {
  const response = await auth.handler(
    new Request(`${BASE_URL}/api/auth/get-session`, {
      headers: { cookie: jar.header(), ...newClientIpHeaders() },
    }),
  );
  const body = (await response.json()) as { user: { email: string } } | null;
  return body?.user.email ?? null;
}

describe("change email config", () => {
  it("is enabled", async () => {
    const { options } = await auth.$context;

    expect(options.user?.changeEmail).toEqual({ enabled: true });
  });
});

describe("asking to change the email", () => {
  it("sends one email, to the new address, with a link back to the profile page", async () => {
    const ada = await signedInUser("Ada");
    const target = newEmail("new");

    const response = await changeEmail(ada.jar, target);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: true });
    await vi.waitFor(() => expect(mailer.messages).toHaveLength(1));
    const [message] = mailer.messages;
    expect(message.to).toBe(target);
    expect(message.subject).toBe("Confirm your new email for Gatehouse");
    expect(message.text).toContain("Hi Ada,");
    expect(message.text).not.toContain(ada.email);
    expect(message.html).not.toContain(ada.email);

    const link = linkSentTo(target);
    expect(link.origin).toBe(BASE_URL);
    expect(link.pathname).toBe("/api/auth/verify-email");
    expect(link.searchParams.get("callbackURL")).toBe(
      CHANGE_EMAIL_CALLBACK_URL,
    );
  });

  it("does not change the email before the link is opened", async () => {
    const ada = await signedInUser();
    const target = newEmail("new");

    await changeEmail(ada.jar, target);
    await vi.waitFor(() => expect(mailer.latest(target)).toBeDefined());

    expect(await userRow(ada.id)).toMatchObject({
      email: ada.email,
      emailVerified: true,
    });
    expect(await sessionEmail(ada.jar)).toBe(ada.email);
    await expect(
      auth.api.signInEmail({ body: { email: target, password: PASSWORD } }),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it("is refused when signed out", async () => {
    const response = await changeEmail(undefined, newEmail("new"));

    expect(response.status).toBe(401);
    expect(mailer.messages).toHaveLength(0);
  });

  it("is refused for the address the account already has", async () => {
    const ada = await signedInUser();

    const response = await changeEmail(ada.jar, ada.email.toUpperCase());

    expect(response.status).toBe(400);
    expect(mailer.messages).toHaveLength(0);
  });

  it("answers the same for an address another account uses, sends nothing and changes nothing", async () => {
    const ada = await signedInUser();
    const grace = await signedInUser("Grace");

    const taken = await changeEmail(ada.jar, grace.email);
    const free = await changeEmail(ada.jar, newEmail("free"));

    expect(taken.status).toBe(free.status);
    expect(await taken.json()).toEqual(await free.json());
    await vi.waitFor(() => expect(mailer.messages).toHaveLength(1));
    expect(mailer.latest(grace.email)).toBeUndefined();
    expect((await userRow(ada.id)).email).toBe(ada.email);
    expect((await userRow(grace.id)).email).toBe(grace.email);
  });

  it("does not send a sign-up verification email to the new address", async () => {
    const ada = await signedInUser();
    const target = newEmail("new");

    await changeEmail(ada.jar, target);
    await vi.waitFor(() => expect(mailer.latest(target)).toBeDefined());

    expect(mailer.messages.map((m) => m.subject)).toEqual([
      "Confirm your new email for Gatehouse",
    ]);
  });
});

describe("the change-email link", () => {
  it("changes the email, keeps it verified and lands on the profile page", async () => {
    const ada = await signedInUser();
    const target = newEmail("new");
    await changeEmail(ada.jar, target);
    await vi.waitFor(() => expect(mailer.latest(target)).toBeDefined());

    const response = await open(linkSentTo(target), ada.jar);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(CHANGE_EMAIL_CALLBACK_URL);
    expect(await userRow(ada.id)).toMatchObject({
      email: target,
      emailVerified: true,
    });
    expect(await sessionEmail(ada.jar)).toBe(target);
  });

  it("lets the user sign in with the new address, and not the old one", async () => {
    const ada = await signedInUser();
    const target = newEmail("new");
    await changeEmail(ada.jar, target);
    await vi.waitFor(() => expect(mailer.latest(target)).toBeDefined());
    await open(linkSentTo(target));

    const result = await auth.api.signInEmail({
      body: { email: target, password: PASSWORD },
    });

    expect(result.user.id).toBe(ada.id);
    await expect(
      auth.api.signInEmail({ body: { email: ada.email, password: PASSWORD } }),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it("works when opened signed out, without signing anyone in", async () => {
    const ada = await signedInUser();
    const target = newEmail("new");
    await changeEmail(ada.jar, target);
    await vi.waitFor(() => expect(mailer.latest(target)).toBeDefined());

    const response = await open(linkSentTo(target));

    expect(response.status).toBe(302);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect((await userRow(ada.id)).email).toBe(target);
  });

  it("is rejected the second time", async () => {
    const ada = await signedInUser();
    const target = newEmail("new");
    await changeEmail(ada.jar, target);
    await vi.waitFor(() => expect(mailer.latest(target)).toBeDefined());
    const link = linkSentTo(target);
    await open(link);

    const again = await open(link);

    expect(again.status).toBe(302);
    expect(locationOf(again).pathname).toBe("/settings/profile");
    expect(locationOf(again).searchParams.get("error")).toBe("INVALID_TOKEN");
    expect((await userRow(ada.id)).email).toBe(target);
  });

  it("is rejected once a newer change went through", async () => {
    const ada = await signedInUser();
    const first = newEmail("first");
    const second = newEmail("second");
    await changeEmail(ada.jar, first);
    await changeEmail(ada.jar, second);
    await vi.waitFor(() => expect(mailer.messages).toHaveLength(2));
    const firstLink = linkSentTo(first);
    await open(linkSentTo(second));

    const stale = await open(firstLink);

    expect(locationOf(stale).searchParams.get("error")).toBe("INVALID_TOKEN");
    expect((await userRow(ada.id)).email).toBe(second);
  });

  it("is rejected when tampered with, and the email stays", async () => {
    const ada = await signedInUser();
    const target = newEmail("new");
    await changeEmail(ada.jar, target);
    await vi.waitFor(() => expect(mailer.latest(target)).toBeDefined());
    const link = linkSentTo(target);
    const [header, payload, signature] = link.searchParams
      .get("token")!
      .split(".");
    const first = signature[0] === "A" ? "B" : "A";
    link.searchParams.set(
      "token",
      `${header}.${payload}.${first}${signature.slice(1)}`,
    );

    const response = await open(link);

    expect(locationOf(response).searchParams.get("error")).toBe(
      "INVALID_TOKEN",
    );
    expect((await userRow(ada.id)).email).toBe(ada.email);
  });

  it("is rejected when forged with another secret to take over an address", async () => {
    const ada = await signedInUser();
    const { signJWT } = await import("better-auth/crypto");
    const forged = await signJWT(
      {
        email: ada.email,
        updateTo: "attacker@example.test",
        requestType: "change-email-verification",
        userId: ada.id,
      },
      "some-other-secret-".padEnd(48, "y"),
      3600,
    );
    const link = new URL(`${BASE_URL}/api/auth/verify-email`);
    link.searchParams.set("token", forged);
    link.searchParams.set("callbackURL", CHANGE_EMAIL_CALLBACK_URL);

    const response = await open(link);

    expect(locationOf(response).searchParams.get("error")).toBe(
      "INVALID_TOKEN",
    );
    expect((await userRow(ada.id)).email).toBe(ada.email);
  });

  it("is rejected when opened by another signed-in user", async () => {
    const ada = await signedInUser();
    const grace = await signedInUser("Grace");
    const target = newEmail("new");
    await changeEmail(ada.jar, target);
    await vi.waitFor(() => expect(mailer.latest(target)).toBeDefined());

    const response = await open(linkSentTo(target), grace.jar);

    expect(locationOf(response).searchParams.get("error")).toBe("INVALID_USER");
    expect((await userRow(ada.id)).email).toBe(ada.email);
    expect((await userRow(grace.id)).email).toBe(grace.email);
  });

  it("is rejected after an hour", async () => {
    const ada = await signedInUser();
    const target = newEmail("new");
    await changeEmail(ada.jar, target);
    await vi.waitFor(() => expect(mailer.latest(target)).toBeDefined());
    const link = linkSentTo(target);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + (VERIFICATION_TOKEN_TTL_SECONDS + 60) * 1000);
    const response = await open(link);
    vi.useRealTimers();

    expect(locationOf(response).searchParams.get("error")).toBe(
      "TOKEN_EXPIRED",
    );
    expect((await userRow(ada.id)).email).toBe(ada.email);
  });

  it("refuses to redirect to another site", async () => {
    const ada = await signedInUser();
    const target = newEmail("new");
    await changeEmail(ada.jar, target);
    await vi.waitFor(() => expect(mailer.latest(target)).toBeDefined());
    const link = linkSentTo(target);
    link.searchParams.set("callbackURL", "https://evil.example/phish");

    const response = await open(link);

    expect(response.status).toBe(403);
    expect((await userRow(ada.id)).email).toBe(ada.email);
  });
});

describe("the rate limit", () => {
  it("stops sending change-email links after the limit", async () => {
    const ada = await signedInUser();
    const ip = nextTestClientIp();
    const { max } = authRateLimitRules["/change-email"];

    for (let i = 0; i < max; i++) {
      const ok = await post(
        "/change-email",
        { newEmail: newEmail("flood") },
        ada.jar,
        ip,
      );
      expect(ok.status).toBe(200);
    }
    await vi.waitFor(() => expect(mailer.messages).toHaveLength(max));

    const blocked = await post(
      "/change-email",
      { newEmail: newEmail("flood") },
      ada.jar,
      ip,
    );

    expect(blocked.status).toBe(429);
    expect(mailer.messages).toHaveLength(max);
  });
});
