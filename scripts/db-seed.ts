/**
 * `pnpm db:seed`: applies the migrations to DATABASE_URL, then writes the
 * demo users and organization from `src/lib/db/seed.ts`. Safe to run again;
 * only what is missing is added. Refuses production and remote databases
 * (see `checkSeedTarget`); `--allow-remote` lifts the remote check only.
 *
 * Runs outside Next.js with tsx, so it loads `.env*` files the way
 * `next dev` does and does not import the app's server-only modules.
 */
import { fileURLToPath } from "node:url";
import { loadEnvConfig } from "@next/env";
import { hashPassword } from "better-auth/crypto";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "../src/lib/db/schema";
import {
  checkSeedTarget,
  formatSeedResult,
  seedDemoData,
} from "../src/lib/db/seed";

const migrationsFolder = fileURLToPath(
  new URL("../src/lib/db/migrations", import.meta.url),
);

async function main() {
  loadEnvConfig(process.cwd(), true);

  const databaseUrl = process.env.DATABASE_URL;
  const refusal = checkSeedTarget({
    databaseUrl,
    nodeEnv: process.env.NODE_ENV,
    allowRemote: process.argv.includes("--allow-remote"),
  });
  if (refusal || !databaseUrl) {
    console.error(refusal ?? "DATABASE_URL is not set.");
    process.exitCode = 1;
    return;
  }

  const client = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder });
    const result = await seedDemoData(db, { hashPassword });
    console.log(formatSeedResult(result));
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    "Seeding failed:",
    error instanceof Error ? error.message : error,
  );
  console.error("Is the database running? Start it with `pnpm db:up`.");
  process.exitCode = 1;
});
