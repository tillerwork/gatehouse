import type { Metadata } from "next";
import Link from "next/link";
import { DeleteAccountForm } from "@/components/settings/delete-account-form";
import { API_KEYS_SETTINGS_PATH } from "@/lib/api-keys";
import { PROFILE_SETTINGS_PATH } from "@/lib/change-email";
import { ORGANIZATIONS_SETTINGS_PATH } from "@/lib/organizations";
import { getLinkedAccounts, requireSession } from "@/lib/session";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: `Settings · ${siteConfig.name}`,
};

/**
 * The settings index: links to each settings page, and the danger zone at
 * the bottom, where users delete their account (see `DeleteAccountForm`).
 */
export default async function SettingsPage() {
  const { user } = await requireSession({ callbackURL: "/settings" });
  const accounts = await getLinkedAccounts();
  const hasPassword = accounts.some(
    (account) => account.providerId === "credential",
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          Account settings for {user.email}.
        </p>
      </div>
      <nav aria-label="Settings">
        <ul className="flex flex-col gap-2">
          <li>
            <Link
              href={PROFILE_SETTINGS_PATH}
              className="flex flex-col gap-1 rounded-lg border border-zinc-200 p-4 hover:bg-zinc-50 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:border-zinc-800 dark:hover:bg-zinc-900"
            >
              <span className="font-medium">Profile</span>
              <span className="text-sm text-zinc-600 dark:text-zinc-400">
                Edit your name and avatar, and change your email address.
              </span>
            </Link>
          </li>
          <li>
            <Link
              href="/settings/accounts"
              className="flex flex-col gap-1 rounded-lg border border-zinc-200 p-4 hover:bg-zinc-50 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:border-zinc-800 dark:hover:bg-zinc-900"
            >
              <span className="font-medium">Sign-in methods</span>
              <span className="text-sm text-zinc-600 dark:text-zinc-400">
                Link or unlink GitHub and Google.
              </span>
            </Link>
          </li>
          <li>
            <Link
              href="/settings/sessions"
              className="flex flex-col gap-1 rounded-lg border border-zinc-200 p-4 hover:bg-zinc-50 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:border-zinc-800 dark:hover:bg-zinc-900"
            >
              <span className="font-medium">Sessions</span>
              <span className="text-sm text-zinc-600 dark:text-zinc-400">
                See where you are signed in and sign out other devices.
              </span>
            </Link>
          </li>
          <li>
            <Link
              href={ORGANIZATIONS_SETTINGS_PATH}
              className="flex flex-col gap-1 rounded-lg border border-zinc-200 p-4 hover:bg-zinc-50 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:border-zinc-800 dark:hover:bg-zinc-900"
            >
              <span className="font-medium">Organizations</span>
              <span className="text-sm text-zinc-600 dark:text-zinc-400">
                Create organizations and switch between them.
              </span>
            </Link>
          </li>
          <li>
            <Link
              href={API_KEYS_SETTINGS_PATH}
              className="flex flex-col gap-1 rounded-lg border border-zinc-200 p-4 hover:bg-zinc-50 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:border-zinc-800 dark:hover:bg-zinc-900"
            >
              <span className="font-medium">API keys</span>
              <span className="text-sm text-zinc-600 dark:text-zinc-400">
                Create keys for scripts that call this app&apos;s API.
              </span>
            </Link>
          </li>
          <li>
            <Link
              href="/settings/security"
              className="flex flex-col gap-1 rounded-lg border border-zinc-200 p-4 hover:bg-zinc-50 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:border-zinc-800 dark:hover:bg-zinc-900"
            >
              <span className="font-medium">
                Password, two-factor authentication and passkeys
              </span>
              <span className="text-sm text-zinc-600 dark:text-zinc-400">
                {user.twoFactorEnabled
                  ? "On. Make new backup codes or turn it off."
                  : "Off. Ask for a code from an app when you sign in."}
              </span>
            </Link>
          </li>
        </ul>
      </nav>
      <DeleteAccountForm email={user.email} hasPassword={hasPassword} />
    </div>
  );
}
