import { afterAll, describe, expect, it, vi } from "vitest";
import type { TestDb } from "@/lib/db/test-utils";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const testDb = vi.hoisted(() => ({ current: undefined as TestDb | undefined }));

// Serve the route from a PGlite database instead of DATABASE_URL.
vi.mock("@/lib/db", async () => {
  const { createTestDb } = await import("@/lib/db/test-utils");
  testDb.current = await createTestDb();
  return { db: testDb.current };
});

vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
vi.stubEnv("BETTER_AUTH_SECRET", "route-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { GET, POST } = await import("./route");

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

const url = (path: string) => `http://localhost:3000/api/auth${path}`;

describe("/api/auth/[...all]", () => {
  it("exports GET and POST handlers", () => {
    expect(typeof GET).toBe("function");
    expect(typeof POST).toBe("function");
  });

  it("answers the health check", async () => {
    const response = await GET(new Request(url("/ok")));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("returns a null session for a signed-out request", async () => {
    const response = await GET(new Request(url("/get-session")));

    expect(response.status).toBe(200);
    expect(await response.json()).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("returns 404 for an unknown auth endpoint", async () => {
    const response = await GET(new Request(url("/does-not-exist")));

    expect(response.status).toBe(404);
  });
});
