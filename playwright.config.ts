import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests (`pnpm test:e2e`) against a production build
 * (`next build` + `next start`) and a real Postgres at `DATABASE_URL`.
 *
 * The server runs with the memory mailer and the test-only endpoints
 * (`E2E_TEST_ENDPOINTS`, see `src/lib/test-mail-endpoint.ts`), so a test can
 * read the verification email without sending any real mail, and with the
 * breached-password check off. Nothing calls GitHub, Google, Have I Been
 * Pwned or any other outside service.
 */
const port = 3000;
const baseURL = `http://localhost:${port}`;
const ci = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: ci,
  retries: 0,
  workers: 1,
  reporter: ci ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // CI builds in an earlier step; locally, build first so the test always
    // runs against the current code.
    command: ci ? "pnpm start" : "pnpm build && pnpm start",
    url: baseURL,
    // A server that is already running (such as `pnpm dev`) would send mail
    // through another mailer, so always start a fresh one.
    reuseExistingServer: false,
    timeout: 300_000,
    stdout: "pipe",
    env: {
      BETTER_AUTH_URL: baseURL,
      MAIL_PROVIDER: "memory",
      E2E_TEST_ENDPOINTS: "true",
      // No calls to Have I Been Pwned (see src/lib/breached-password.ts).
      BREACHED_PASSWORD_CHECK: "false",
    },
  },
});
