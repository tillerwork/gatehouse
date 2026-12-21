import { createAuthClient } from "better-auth/react";

/**
 * The one Better Auth client, for client components (`useSession`,
 * `signIn`, `signOut`, ...). Server code uses `getSession()` from
 * `@/lib/session` instead.
 *
 * No `baseURL` is set: the auth API is served by this same app under
 * `/api/auth`, so the client calls the origin of the page it runs on.
 */
export const authClient = createAuthClient();
