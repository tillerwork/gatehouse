"use client";

import { useSearchParams } from "next/navigation";
import { useTranslator } from "@/components/i18n/i18n-provider";
import { isAddAccountSearch } from "@/lib/multi-session";

/**
 * On `/sign-in?addAccount=1` (the user menu's "Add another account"), says
 * that signing in adds an account instead of replacing the current one.
 * Render it inside `<Suspense>`: it reads the search params.
 */
export function AddAccountNotice() {
  const searchParams = useSearchParams();
  const { t } = useTranslator();
  if (!isAddAccountSearch(searchParams.toString())) return null;
  return (
    <p className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700 dark:border-zinc-700 dark:text-zinc-300">
      {t("signIn.addingAccount")}
    </p>
  );
}
