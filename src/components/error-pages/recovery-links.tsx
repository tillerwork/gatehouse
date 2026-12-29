"use client";

import Link from "next/link";
import { authClient } from "@/lib/auth-client";

const linkClassName =
  "rounded-md border border-zinc-200 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:border-zinc-800 dark:hover:bg-zinc-800";

/**
 * The ways out of the 404 and error pages: always the home page, and the
 * dashboard once the visitor is signed in. It reads the session on the
 * client with `useSession()`, like the header, so the pages stay statically
 * renderable (Cache Components) and never read the request.
 */
export function RecoveryLinks() {
  const { data: session } = authClient.useSession();

  return (
    <nav aria-label="Recovery links" className="flex flex-wrap gap-3">
      <Link href="/" className={linkClassName}>
        Go to the home page
      </Link>
      {session?.user ? (
        <Link href="/dashboard" className={linkClassName}>
          Go to your dashboard
        </Link>
      ) : null}
    </nav>
  );
}
