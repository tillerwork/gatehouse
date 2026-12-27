import { Suspense } from "react";
import { ProtectedFallback } from "@/components/protected-fallback";
import { RequireAdmin } from "@/components/require-admin";

/**
 * Shell for `/admin` and everything under it. `RequireAdmin` checks on the
 * server that the user is signed in (otherwise `/sign-in`, then back here)
 * and has the app `admin` role (otherwise a 404). The check reads the
 * request, so it streams in behind `<Suspense>` (Cache Components). Pages
 * under it call `requireAdmin()` too, because a layout does not re-render
 * on client-side navigation and does not stop its pages from rendering.
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-6 py-12">
      <Suspense fallback={<ProtectedFallback />}>
        <RequireAdmin>{children}</RequireAdmin>
      </Suspense>
    </main>
  );
}
