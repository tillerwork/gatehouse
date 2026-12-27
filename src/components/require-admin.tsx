import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/session";

/**
 * Server component that renders `children` only for a user with the app
 * `admin` role. Signed-out visitors are sent to `/sign-in`; signed-in users
 * without the role get a 404 (see `requireAdmin`).
 *
 * Like `RequireSession`, render it inside `<Suspense>` (Cache Components)
 * and keep the check in each page too.
 */
export async function RequireAdmin({ children }: { children: ReactNode }) {
  await requireAdmin();
  return children;
}
