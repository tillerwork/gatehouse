import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/lib/env";
import * as schema from "./schema";

/**
 * The app's Drizzle instance, backed by the `postgres` driver and
 * `env.DATABASE_URL`. The driver connects lazily on the first query, so
 * importing this module (for example during `next build`) opens no
 * connection.
 */

// Reuse one client across hot reloads in dev so each edit does not open a
// new connection pool.
const globalForDb = globalThis as typeof globalThis & {
  gatehousePg?: postgres.Sql;
};

const client = globalForDb.gatehousePg ?? postgres(env.DATABASE_URL);
if (process.env.NODE_ENV !== "production") globalForDb.gatehousePg = client;

export const db = drizzle(client, { schema });

export type Db = typeof db;
