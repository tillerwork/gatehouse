import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { auth } from "@/lib/auth";

/** The signed-in user and their session, as returned by Better Auth. */
export type Session = typeof auth.$Infer.Session;

/**
 * Returns the session for the current request, or `null` when nobody is
 * signed in or the session cookie is invalid or expired. Reads the incoming
 * request headers, so it works in server components, server actions and route
 * handlers. Using it opts the route into dynamic rendering.
 *
 * Wrapped in React `cache`, so several server components rendering the same
 * request share one lookup.
 */
export const getSession = cache(async (): Promise<Session | null> =>
  auth.api.getSession({ headers: await headers() }),
);
