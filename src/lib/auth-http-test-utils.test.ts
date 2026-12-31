import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  authHttp,
  codeSentTo,
  createVerifiedUser,
  linkSentTo,
  sessionCookieFrom,
} from "@/lib/auth-http-test-utils";
import { user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "auth-http-test-utils-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");

const PASSWORD = "correct horse battery staple";

let db: TestDb;
let auth: ReturnType<typeof createAuth>;
const mailer = createMemoryMailer();
const http = authHttp(() => auth, BASE_URL);

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db, { mailer });
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

/** Request helpers bound to a fake handler that records every request. */
function recording() {
  const requests: Request[] = [];
  const fake = authHttp(
    () => ({
      handler: async (request: Request) => {
        requests.push(request);
        return new Response(null, { status: 204 });
      },
    }),
    BASE_URL,
  );
  return { fake, requests };
}

function message(to: string, text: string) {
  return { to, subject: "Hello", text, html: `<p>${text}</p>` };
}

describe("authHttp", () => {
  it("POSTs JSON to the auth path from the app's own origin", async () => {
    const { fake, requests } = recording();

    await fake.post("/sign-in/email", { email: "a@example.test" });

    const [request] = requests;
    expect(request.method).toBe("POST");
    expect(request.url).toBe(`${BASE_URL}/api/auth/sign-in/email`);
    expect(request.headers.get("content-type")).toBe("application/json");
    expect(request.headers.get("origin")).toBe(BASE_URL);
    expect(await request.json()).toEqual({ email: "a@example.test" });
  });

  it("sends each request from a new client IP unless one is given", async () => {
    const { fake, requests } = recording();

    await fake.post("/sign-up/email", {});
    await fake.get("/get-session");
    await fake.post("/sign-up/email", {}, { ip: "10.9.9.9" });

    const ips = requests.map((r) => r.headers.get("x-forwarded-for"));
    expect(ips[0]).toMatch(/^10\.\d+\.\d+\.\d+$/);
    expect(ips[1]).toMatch(/^10\.\d+\.\d+\.\d+$/);
    expect(ips[0]).not.toBe(ips[1]);
    expect(ips[2]).toBe("10.9.9.9");
  });

  it("sends a cookie only when there is one, and extra headers last", async () => {
    const { fake, requests } = recording();

    await fake.get("/get-session", { cookie: "" });
    await fake.get("/get-session", {
      cookie: "a=1",
      headers: { "user-agent": "Test", origin: "https://evil.example.test" },
    });

    expect(requests[0].headers.has("cookie")).toBe(false);
    expect(requests[1].headers.get("cookie")).toBe("a=1");
    expect(requests[1].headers.get("user-agent")).toBe("Test");
    expect(requests[1].headers.get("origin")).toBe("https://evil.example.test");
  });

  it("opens a link without following its redirect", async () => {
    const { fake, requests } = recording();

    await fake.open(new URL("/api/auth/verify-email?token=t", BASE_URL), {
      cookie: "a=1",
    });

    const [request] = requests;
    expect(request.method).toBe("GET");
    expect(request.redirect).toBe("manual");
    expect(request.url).toBe(`${BASE_URL}/api/auth/verify-email?token=t`);
    expect(request.headers.get("cookie")).toBe("a=1");
  });

  it("reads the auth instance when the request is sent, not when bound", async () => {
    let current = { handler: async () => new Response("first") };
    const late = authHttp(() => current, BASE_URL);
    current = { handler: async () => new Response("second") };

    expect(await (await late.get("/ok")).text()).toBe("second");
  });
});

describe("linkSentTo", () => {
  it("reads the link from the latest email to that address", async () => {
    const mail = createMemoryMailer();
    await mail.send(message("a@example.test", "Old: https://app.test/old"));
    await mail.send(message("a@example.test", "New: https://app.test/new x"));
    await mail.send(message("b@example.test", "Other: https://app.test/b"));

    expect(linkSentTo(mail, "a@example.test").toString()).toBe(
      "https://app.test/new",
    );
  });

  it("throws a clear error when nothing was sent to the address", async () => {
    const mail = createMemoryMailer();
    await mail.send(message("b@example.test", "https://app.test/b"));

    expect(() => linkSentTo(mail, "a@example.test")).toThrow(
      "no email sent to a@example.test",
    );
  });

  it("throws a clear error when the email has no link", async () => {
    const mail = createMemoryMailer();
    await mail.send(message("a@example.test", "No link here"));

    expect(() => linkSentTo(mail, "a@example.test")).toThrow(
      "no link in the latest email to a@example.test",
    );
  });
});

describe("codeSentTo", () => {
  it("reads the code from the latest email to that address", async () => {
    const mail = createMemoryMailer();
    await mail.send(message("a@example.test", "Code:\n\n111111\n"));
    await mail.send(
      message("a@example.test", "Code:\n\n222222\n\nFor 5 minutes"),
    );
    await mail.send(message("b@example.test", "Code:\n\n333333"));

    expect(codeSentTo(mail, "a@example.test")).toBe("222222");
  });

  it("throws a clear error when nothing was sent to the address", async () => {
    const mail = createMemoryMailer();
    await mail.send(message("b@example.test", "333333"));

    expect(() => codeSentTo(mail, "a@example.test")).toThrow(
      "no email sent to a@example.test",
    );
  });

  it("throws a clear error when the email has no code", async () => {
    const mail = createMemoryMailer();
    await mail.send(message("a@example.test", "Valid for 300 seconds"));

    expect(() => codeSentTo(mail, "a@example.test")).toThrow(
      "no code in the latest email to a@example.test",
    );
  });
});

describe("sessionCookieFrom", () => {
  it("returns the session cookie pair a response sets", () => {
    const headers = new Headers();
    headers.append("set-cookie", "other=1; Path=/");
    headers.append(
      "set-cookie",
      `${SESSION_COOKIE_NAME}=abc.def=; Path=/; HttpOnly`,
    );

    expect(sessionCookieFrom(new Response(null, { headers }))).toBe(
      `${SESSION_COOKIE_NAME}=abc.def=`,
    );
  });

  it("returns null when the response sets none or only clears it", () => {
    const cleared = new Headers();
    cleared.append("set-cookie", `${SESSION_COOKIE_NAME}=; Max-Age=0; Path=/`);

    expect(sessionCookieFrom(new Response(null))).toBeNull();
    expect(sessionCookieFrom(new Response(null, { headers: cleared }))).toBe(
      null,
    );
  });
});

describe("createVerifiedUser", () => {
  it("saves a verified user who can sign in with the password", async () => {
    const email = "verified@example.test";

    const created = await createVerifiedUser(http, db, {
      email,
      password: PASSWORD,
      name: "Ada",
    });

    const [row] = await db.select().from(user).where(eq(user.email, email));
    expect(created).toEqual({ id: row.id, email });
    expect(row).toMatchObject({ name: "Ada", emailVerified: true });
    const signIn = await http.post("/sign-in/email", {
      email,
      password: PASSWORD,
    });
    expect(signIn.status).toBe(200);
    expect(sessionCookieFrom(signIn)).not.toBeNull();
  });

  it("throws with the status when sign-up fails", async () => {
    await expect(
      createVerifiedUser(http, db, {
        email: "short@example.test",
        password: "short",
      }),
    ).rejects.toThrow(/sign-up for short@example.test failed with 400/);
  });
});
