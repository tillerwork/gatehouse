import { Suspense } from "react";
import { ProtectedFallback } from "@/components/protected-fallback";
import { RequireSession } from "@/components/require-session";

/**
 * Shell for `/dashboard` and everything under it. `RequireSession` checks the
 * session on the server and sends signed-out visitors to `/sign-in`, then
 * back here once they sign in. The check reads the request, so it streams in
 * behind `<Suspense>` (Cache Components). Pages under it call
 * `requireSession()` too, because a layout does not re-render on client-side
 * navigation and does not stop its pages from rendering.
 */
export default function DashboardLayout({
  children,
}: LayoutProps<"/dashboard">) {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-6 py-12">
      <Suspense fallback={<ProtectedFallback />}>
        <RequireSession callbackURL="/dashboard">{children}</RequireSession>
      </Suspense>
    </main>
  );
}
