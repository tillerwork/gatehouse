import type { ReactNode } from "react";
import { requireSession } from "@/lib/session";

type RequireSessionProps = {
  /** Where to return after sign-in, such as `/settings`. */
  callbackURL?: string;
  children: ReactNode;
};

/**
 * Server component that renders `children` only for a signed-in user and
 * otherwise redirects to `/sign-in` (see `requireSession`).
 *
 * With Cache Components a session read cannot be prerendered, so render
 * this inside a `<Suspense>` boundary: the static shell around it still
 * prerenders and the checked content streams in. It does not replace the
 * check in each page, because Next.js renders a route's pages even when a
 * layout does not show them.
 */
export async function RequireSession({
  callbackURL,
  children,
}: RequireSessionProps) {
  await requireSession({ callbackURL });
  return children;
}
