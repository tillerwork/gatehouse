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
  },
});
