import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import * as fixtureSchema from "./__fixtures__/schema";
import { createTestDb, type TestDb } from "./test-utils";

const fixtureMigrations = fileURLToPath(
  new URL("./__fixtures__/migrations", import.meta.url),
);

const open: TestDb<Record<string, unknown>>[] = [];

async function track<T extends TestDb<Record<string, unknown>>>(
  db: Promise<T>,
): Promise<T> {
  const ready = await db;
  open.push(ready);
  return ready;
}

async function tableExists(db: TestDb<Record<string, unknown>>, name: string) {
  const result = await db.execute<{ exists: boolean }>(
    sql`select to_regclass(${`public.${name}`}) is not null as exists`,
  );
  return result.rows[0]?.exists;
}

afterEach(async () => {
  await Promise.all(open.splice(0).map((db) => db.$client.close()));
});

describe("createTestDb", () => {
  it("returns a working database with the app migrations applied", async () => {
    const db = await track(createTestDb());

    const result = await db.execute<{ answer: number }>(
      sql`select 1 + 1 as answer`,
    );

    expect(result.rows).toEqual([{ answer: 2 }]);
  });

  // Boots two databases and applies every migration to each, which can take
  // more than Vitest's 5-second default on a busy CI runner.
  it("gives every call its own isolated database", async () => {
    const first = await track(createTestDb());
    const second = await track(createTestDb());

    await first.execute(sql`create table only_in_first (id int)`);
    await first.execute(sql`insert into only_in_first values (1)`);

    expect(await tableExists(first, "only_in_first")).toBe(true);
    expect(await tableExists(second, "only_in_first")).toBe(false);
  }, 20_000);

  it("applies migrations and supports typed queries on the schema", async () => {
    const db = await track(
      createTestDb({
        schema: fixtureSchema,
        migrationsFolder: fixtureMigrations,
      }),
    );

    await db.insert(fixtureSchema.notes).values({ body: "hello" });
    const rows = await db.select().from(fixtureSchema.notes);

    expect(rows).toEqual([{ id: 1, body: "hello" }]);
    const applied = await db.execute<{ count: number }>(
      sql`select count(*)::int as count from drizzle.__drizzle_migrations`,
    );
    expect(applied.rows).toEqual([{ count: 1 }]);
  });

  it("fails loudly when the migrations folder does not exist", async () => {
    await expect(
      createTestDb({ migrationsFolder: "/does/not/exist" }),
    ).rejects.toThrow();
  });
});
