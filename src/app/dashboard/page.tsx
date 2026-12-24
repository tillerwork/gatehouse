import type { Metadata } from "next";
import { requireSession } from "@/lib/session";
import { siteConfig } from "@/lib/site";
import { displayName } from "@/lib/user-display";

export const metadata: Metadata = {
  title: `Dashboard · ${siteConfig.name}`,
};

export default async function DashboardPage() {
  const { user } = await requireSession({ callbackURL: "/dashboard" });

  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
      <p className="text-zinc-600 dark:text-zinc-400">
        Signed in as {displayName(user)}.
      </p>
    </div>
  );
}
