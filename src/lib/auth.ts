import "server-only";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import * as schema from "@/lib/db/schema";
import { env } from "@/lib/env";
import { passwordPolicy } from "@/lib/password-policy";
import { siteConfig } from "@/lib/site";
import { socialProvidersFrom } from "@/lib/social-providers";

/**
 * Any Drizzle Postgres database with the app schema: the app's `postgres`
 * client in production, or a PGlite database from `createTestDb()` in tests.
 */
export type AuthDb = PgDatabase<PgQueryResultHKT, typeof schema>;

/**
 * The options every Better Auth instance in this repo shares, minus plugins.
 * `createAuth` adds the app's plugins; the test-only instance in
 * `auth-test-utils.ts` adds Better Auth's `testUtils` instead, so sessions it
 * creates are valid for the app instance too.
 *
 * The secret and base URL come only from the validated `env`, so a missing or
 * short `BETTER_AUTH_SECRET` fails at startup instead of falling back to
 * Better Auth's built-in development secret.
 *
 * Email/password accounts are on, with the lengths from `passwordPolicy`.
 * Passwords are hashed with Better Auth's default (scrypt) and stored only on
 * the `credential` account row, never in plain text.
 *
 * Social providers (GitHub, Google) are on only when their client id and
 * secret are both set in `env`; see `socialProvidersFrom`.
 *
 * The origin check (callback URLs must be relative or on a trusted origin,
 * and cookie-carrying requests must come from one) is pinned on. Better Auth
 * already enables it outside tests, but turns it off when NODE_ENV is "test";
 * pinning it keeps a stray NODE_ENV from disabling it and lets tests prove it.
 */
export function authOptions(database: AuthDb) {
  return {
    appName: siteConfig.name,
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(database, { provider: "pg", schema }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: passwordPolicy.minLength,
      maxPasswordLength: passwordPolicy.maxLength,
    },
    socialProviders: socialProvidersFrom(env),
    advanced: {
      disableOriginCheck: false,
    },
  } satisfies BetterAuthOptions;
}

/**
 * Builds a Better Auth instance on top of the given database. The app uses
 * the single `auth` instance below; tests call this with a PGlite database.
 */
export function createAuth(database: AuthDb) {
  return betterAuth({
    ...authOptions(database),
    // Lets server actions set auth cookies; must stay the last plugin.
    plugins: [nextCookies()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

export const auth: Auth = createAuth(db);
