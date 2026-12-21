import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const globalForDb = globalThis as typeof globalThis & { gatehousePg?: unknown };

async function loadDbModule() {
  vi.resetModules();
  return import("./index");
}

beforeEach(() => {
  delete globalForDb.gatehousePg;
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_SECRET", "a".repeat(32));
  vi.stubEnv(
    "DATABASE_URL",
    "postgres://app:pw@db.example.test:6543/gatehouse_test",
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  delete globalForDb.gatehousePg;
});

describe("db", () => {
  it("creates the postgres client from env.DATABASE_URL", async () => {
    const { db } = await loadDbModule();

    // The driver is lazy: building the client parses the URL without
    // connecting, so this test needs no database or network.
    expect(db.$client.options.host).toEqual(["db.example.test"]);
    expect(db.$client.options.port).toEqual([6543]);
    expect(db.$client.options.database).toBe("gatehouse_test");
    expect(db.$client.options.user).toBe("app");
  });

  it("reuses one client across module reloads outside production", async () => {
    const first = await loadDbModule();
    const second = await loadDbModule();

    expect(second.db.$client).toBe(first.db.$client);
  });
});
