import type { Metadata } from "next";
import { RecoveryLinks } from "@/components/error-pages/recovery-links";
import { NOT_FOUND_COPY } from "@/lib/error-pages";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: `${NOT_FOUND_COPY.title} · ${siteConfig.name}`,
};

/**
 * The 404 page: unmatched URLs and every `notFound()` call (for example
 * `/admin` for anyone without the admin role) land here, inside the root
 * layout. It stays a Server Component that reads nothing from the request,
 * because Next.js sends the root `not-found` with every route.
 */
export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 px-6 py-24">
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-zinc-500">404</p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {NOT_FOUND_COPY.title}
        </h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          {NOT_FOUND_COPY.message}
        </p>
      </div>
      <RecoveryLinks />
    </main>
  );
}
