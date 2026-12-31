"use client";

import { useSearchParams } from "next/navigation";
import { isAddAccountSearch } from "@/lib/multi-session";

/**
 * On `/sign-in?addAccount=1` (the user menu's "Add another account"), says
 * that signing in adds an account instead of replacing the current one.
 * Render it inside `<Suspense>`: it reads the search params.
 */
export function AddAccountNotice() {
  const searchParams = useSearchParams();
  if (!isAddAccountSearch(searchParams.toString())) return null;
  return (
    <p className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700 dark:border-zinc-700 dark:text-zinc-300">
      You&apos;re adding another account. You stay signed in to the accounts you
      already use here.
    </p>
  );
}
