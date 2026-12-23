import { betterAuth, type User } from "better-auth";
import { testUtils } from "better-auth/plugins";
import { type AuthDb, type AuthDeps, authOptions } from "@/lib/auth";

/**
 * Test-only. Never import this from app code.
 *
 * A Better Auth instance with the same options as the app's (`authOptions`:
 * database, secret, base URL) plus Better Auth's `testUtils` plugin, which
 * can create users and signed-in sessions directly. Because the secret and
 * database are shared, a session cookie made here is accepted by the app's
 * `auth` instance. Kept separate so `testUtils` never reaches production.
 */
export function createTestAuth(database: AuthDb, deps: AuthDeps = {}) {
  return betterAuth({
    ...authOptions(database, deps),
    plugins: [testUtils()],
  });
}

/**
 * Saves a new user (pass `overrides` to set fields such as `email`) and signs
 * them in. Returns the user, the session, its token, and `headers` carrying
 * the signed session cookie, ready to pass to a request or `getSession`.
 */
export async function createTestSession(
  database: AuthDb,
  overrides: Partial<User> = {},
) {
  const { test } = await createTestAuth(database).$context;
  const user = await test.saveUser(test.createUser(overrides));
  return test.login({ userId: user.id });
}
