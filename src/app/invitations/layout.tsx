import { Suspense } from "react";
import { ProtectedFallback } from "@/components/protected-fallback";

/**
 * Shell for `/invitations/<id>`. The page checks the session itself, with
 * the invitation's own path as the place to come back to after sign-in
 * (a layout does not know the id without reading the params), and reads
 * the request, so it streams in behind `<Suspense>` (Cache Components).
 * `src/proxy.ts` already sends visitors without a session cookie to sign in.
 */
export default function InvitationsLayout({
  children,
}: LayoutProps<"/invitations">) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-8 px-6 py-12">
      <Suspense fallback={<ProtectedFallback />}>{children}</Suspense>
    </main>
  );
}
