import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as appSchema from "./schema";

/** Where `pnpm db:generate` writes the app's migrations. */
export const migrationsFolder = fileURLToPath(
  new URL("./migrations", import.meta.url),
);

export type TestDb<TSchema extends Record<string, unknown> = typeof appSchema> =
  PgliteDatabase<TSchema> & { $client: PGlite };

export interface CreateTestDbOptions<TSchema extends Record<string, unknown>> {
  /** Drizzle schema for typed queries. Defaults to the app schema. */
  schema?: TSchema;
  /** Migrations to apply. Defaults to the app's migrations folder. */
  migrationsFolder?: string;
}

/**
 * Starts a fresh in-memory Postgres (PGlite), applies the migrations and
 * returns a Drizzle instance for it. Nothing touches the network or disk
 * besides reading the migration files, and every call gets its own empty
 * database. Close it when done: `await db.$client.close()`.
 */
export async function createTestDb<
  TSchema extends Record<string, unknown> = typeof appSchema,
>(options: CreateTestDbOptions<TSchema> = {}): Promise<TestDb<TSchema>> {
  const folder = options.migrationsFolder ?? migrationsFolder;
  const client = new PGlite();
  const db = drizzle({
    client,
    schema: (options.schema ?? appSchema) as TSchema,
  });

  try {
    await migrate(db, { migrationsFolder: folder });
  } catch (error) {
    await client.close();
    throw error;
  }

  return db;
}
