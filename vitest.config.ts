import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    // Tests never call the network; the breached-password tests turn the
    // check back on with a stubbed `fetch` (see breached-password.ts).
    env: { BREACHED_PASSWORD_CHECK: "false" },
    // Collected only with `pnpm test:coverage` (`vitest run --coverage`).
    coverage: {
      provider: "v8",
      // Every source file counts, including ones no test imports yet.
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/**/*.d.ts",
        "src/**/__fixtures__/**",
        // Test-only helpers.
        "src/lib/auth-http-test-utils.ts",
        "src/lib/auth-test-utils.ts",
        "src/lib/passkey-test-utils.ts",
        "src/lib/test-client-ip.ts",
        "src/lib/totp-test-utils.ts",
        "src/lib/db/test-utils.ts",
      ],
      // text-summary goes to the CI job log; html is for local browsing.
      reporter: ["text-summary", "html"],
      thresholds: {
        // About two points below the current numbers (statements 94.1,
        // branches 90.3, functions 96.1, lines 96.1), so CI fails if coverage
        // of the server and shared code drops. Raise them as coverage grows.
        "src/lib/**": {
          statements: 92,
          branches: 88,
          functions: 94,
          lines: 94,
        },
      },
    },
  },
});
