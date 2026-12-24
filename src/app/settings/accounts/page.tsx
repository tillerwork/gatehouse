import type { Metadata } from "next";
import Link from "next/link";
import { SignInMethodsManager } from "@/components/settings/sign-in-methods-manager";
import { env } from "@/lib/env";
import { getLinkedAccounts, requireSession } from "@/lib/session";
import { manageSignInMethods } from "@/lib/sign-in-methods";
import { siteConfig } from "@/lib/site";
import { enabledSocialProviders } from "@/lib/social-providers";

export const metadata: Metadata = {
  title: `Sign-in methods · ${siteConfig.name}`,
};

const linkClass =
  "rounded-sm text-sm font-medium text-zinc-900 underline focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:text-zinc-100";

/**
 * Lists the user's sign-in methods with Link / Unlink actions for the social
 * providers that are switched on. The server action behind Unlink re-checks
 * the session and refuses to remove the last method.
 */
export default async function AccountsSettingsPage() {
  await requireSession({ callbackURL: "/settings/accounts" });
  const accounts = await getLinkedAccounts();
  const { methods, linkedCount } = manageSignInMethods(
    accounts,
    enabledSocialProviders(env),
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href="/settings" className={linkClass}>
          Back to settings
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">
          Sign-in methods
        </h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          {linkedCount === 0
            ? "No sign-in methods are linked to this account yet."
            : `${linkedCount} of ${methods.length} linked. Link another account to have more than one way in.`}
        </p>
      </div>
      <SignInMethodsManager methods={methods} />
    </div>
  );
}
