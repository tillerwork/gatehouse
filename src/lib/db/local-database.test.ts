import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

/**
 * Keeps `docker-compose.yml`, `.env.example` and the `db:*` scripts in step:
 * copying `.env.example` to `.env.local` and running `pnpm db:up` must give
 * a database the app can reach. Reads the files only; no Docker needed.
 */

async function exampleDatabaseUrl() {
  const example = await readFile(".env.example", "utf8");
  const value = example.match(/^DATABASE_URL=(.*)$/m)?.[1];
  if (!value) throw new Error("DATABASE_URL missing from .env.example");
  return new URL(value);
}

/** The value of `key: value` in the compose file, without quotes. */
function composeValue(compose: string, key: string) {
  const match = compose.match(
    new RegExp(`^\\s+${key}:\\s*"?([^"\\n]+)"?$`, "m"),
  );
  return match?.[1].trim();
}

describe("docker-compose.yml", () => {
  it("creates the user, password and database from .env.example", async () => {
    const [compose, url] = await Promise.all([
      readFile("docker-compose.yml", "utf8"),
      exampleDatabaseUrl(),
    ]);
    expect(composeValue(compose, "POSTGRES_USER")).toBe(url.username);
    expect(composeValue(compose, "POSTGRES_PASSWORD")).toBe(url.password);
    expect(composeValue(compose, "POSTGRES_DB")).toBe(url.pathname.slice(1));
  });

  it("publishes the port from .env.example on 127.0.0.1 only", async () => {
    const [compose, url] = await Promise.all([
      readFile("docker-compose.yml", "utf8"),
      exampleDatabaseUrl(),
    ]);
    expect(url.hostname).toBe("localhost");
    const port = url.port || "5432";
    expect(compose).toContain(`- "127.0.0.1:${port}:5432"`);
  });

  it("keeps the data in a named volume and has a health check", async () => {
    const compose = await readFile("docker-compose.yml", "utf8");
    expect(compose).toMatch(
      /^\s+- gatehouse-postgres:\/var\/lib\/postgresql\/data$/m,
    );
    expect(compose).toMatch(/^volumes:\n(?:\s*#.*\n)*\s+gatehouse-postgres:/m);
    expect(compose).toContain("pg_isready");
  });
});

describe("package.json scripts", () => {
  it("has db:up and db:seed", async () => {
    const pkg = JSON.parse(await readFile("package.json", "utf8")) as {
      scripts: Record<string, string>;
    };
    // --wait returns once the health check passes, so db:seed can run next.
    expect(pkg.scripts["db:up"]).toBe("docker compose up -d --wait");
    expect(pkg.scripts["db:seed"]).toBe("tsx scripts/db-seed.ts");
  });
});

describe("README getting started", () => {
  it("shows the demo logins the seed creates", async () => {
    const { demoData } = await import("./seed");
    const readme = await readFile("README.md", "utf8");
    expect(readme).toContain("pnpm db:up");
    expect(readme).toContain("pnpm db:seed");
    expect(readme).toContain(`\`${demoData.password}\``);
    expect(readme).toContain(`\`${demoData.owner.email}\``);
    expect(readme).toContain(`\`${demoData.member.email}\``);
  });
});
