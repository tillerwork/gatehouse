import type { Metadata } from "next";
import Link from "next/link";
import { ProfileCard } from "@/components/dashboard/profile-card";
import { SignInMethodsCard } from "@/components/dashboard/sign-in-methods-card";
import { env } from "@/lib/env";
import { getLinkedAccounts, requireSession } from "@/lib/session";
import { summarizeSignInMethods } from "@/lib/sign-in-methods";
import { siteConfig } from "@/lib/site";
import { enabledSocialProviders } from "@/lib/social-providers";
import { displayName } from "@/lib/user-display";

export const metadata: Metadata = {
  title: `Dashboard · ${siteConfig.name}`,
};

/**
 * The landing page after sign-in: the user's profile and the sign-in methods
 * linked to their account. Everything shown comes from the server-side
 * session check, so it proves the session works end to end.
 */
export default async function DashboardPage() {
  const { user } = await requireSession({ callbackURL: "/dashboard" });
  const accounts = await getLinkedAccounts();
  const signInMethods = summarizeSignInMethods(
    accounts,
    enabledSocialProviders(env),
  );

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-zinc-600 dark:text-zinc-400">
            Signed in as {displayName(user)}.
          </p>
        </div>
        <Link
          href="/settings"
          className="rounded-md border border-zinc-200 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:border-zinc-800 dark:hover:bg-zinc-800"
        >
          Account settings
        </Link>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <ProfileCard user={user} />
        <SignInMethodsCard summary={signInMethods} />
      </div>
    </div>
  );
}
