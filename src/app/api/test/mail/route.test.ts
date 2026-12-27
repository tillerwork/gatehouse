import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TEST_MAIL_ENDPOINT_PATH } from "@/lib/test-mail-endpoint";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

// `connection()` needs a Next.js request scope; the route only awaits it so
// it is never prerendered at build time.
const connection = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection,
}));

const validEnv = {
  BETTER_AUTH_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: "test-mail-route-secret-".padEnd(48, "x"),
  DATABASE_URL: "postgres://postgres:postgres@localhost:5432/gatehouse",
};

const to = "ada@example.test";
const secretLink =
  "http://localhost:3000/api/auth/verify-email?token=secret-token-123";

/**
 * Loads the route as a fresh server would with these variables, after the
 * app's mailer has "sent" a verification email to `to`.
 */
async function loadRoute(vars: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(vars)) vi.stubEnv(key, value);
  vi.resetModules();
  const { mailer } = await import("@/lib/mail");
  vi.spyOn(console, "info").mockImplementation(() => {});
  await mailer.send({ to, subject: "Verify", text: `Open ${secretLink}` });
  return import("./route");
}

function get() {
  return new Request(
    `http://localhost:3000${TEST_MAIL_ENDPOINT_PATH}?to=${encodeURIComponent(to)}`,
  );
}

beforeEach(() => {
  for (const [key, value] of Object.entries(validEnv)) vi.stubEnv(key, value);
  connection.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/test/mail outside the test environment", () => {
  it("answers 404 by default", async () => {
    const { GET } = await loadRoute({
      MAIL_PROVIDER: undefined,
      E2E_TEST_ENDPOINTS: undefined,
    });

    const response = await GET(get());

    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("secret-token-123");
  });

  it("answers 404 with the memory mailer unless E2E_TEST_ENDPOINTS=true", async () => {
    for (const flag of [undefined, "", "false"]) {
      const { GET } = await loadRoute({
        MAIL_PROVIDER: "memory",
        E2E_TEST_ENDPOINTS: flag,
      });
      const response = await GET(get());
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain("secret-token-123");
    }
  });

  it("answers 404 in production with the console mailer, even when E2E_TEST_ENDPOINTS=true", async () => {
    const { GET } = await loadRoute({
      NODE_ENV: "production",
      MAIL_PROVIDER: "console",
      E2E_TEST_ENDPOINTS: "true",
    });

    const response = await GET(get());

    expect(response.status).toBe(404);
  });

  it("refuses to start with an unknown E2E_TEST_ENDPOINTS value", async () => {
    await expect(
      loadRoute({ MAIL_PROVIDER: "memory", E2E_TEST_ENDPOINTS: "yes" }),
    ).rejects.toThrow('E2E_TEST_ENDPOINTS: must be "true" or "false"');
  });
});

describe("GET /api/test/mail in the end-to-end test environment", () => {
  it("returns the latest email sent to the address", async () => {
    const { GET } = await loadRoute({
      MAIL_PROVIDER: "memory",
      E2E_TEST_ENDPOINTS: "true",
    });

    const response = await GET(get());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      to,
      subject: "Verify",
      text: `Open ${secretLink}`,
    });
  });

  it("always runs at request time, never prerendered", async () => {
    const { GET } = await loadRoute({
      MAIL_PROVIDER: "memory",
      E2E_TEST_ENDPOINTS: "true",
    });

    await GET(get());

    expect(connection).toHaveBeenCalledTimes(1);
  });
});
