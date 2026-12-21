import { pgTable, serial, text } from "drizzle-orm/pg-core";

/**
 * Test-only schema. Its migration in `./migrations` was generated with
 * drizzle-kit and proves that `createTestDb()` applies migrations.
 */
export const notes = pgTable("notes", {
  id: serial("id").primaryKey(),
  body: text("body").notNull(),
});
