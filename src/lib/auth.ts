import "server-only";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import * as schema from "@/lib/db/schema";
import { env } from "@/lib/env";
import { siteConfig } from "@/lib/site";

/**
 * Any Drizzle Postgres database with the app schema: the app's `postgres`
 * client in production, or a PGlite database from `createTestDb()` in tests.
 */
export type AuthDb = PgDatabase<PgQueryResultHKT, typeof schema>;

/**
 * Builds a Better Auth instance on top of the given database. The app uses
 * the single `auth` instance below; tests call this with a PGlite database.
 *
 * The secret and base URL come only from the validated `env`, so a missing or
 * short `BETTER_AUTH_SECRET` fails at startup instead of falling back to
 * Better Auth's built-in development secret.
 */
export function createAuth(database: AuthDb) {
  return betterAuth({
    appName: siteConfig.name,
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(database, { provider: "pg", schema }),
    // Lets server actions set auth cookies; must stay the last plugin.
    plugins: [nextCookies()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

export const auth: Auth = createAuth(db);
