import type { Metadata } from "next";
import Link from "next/link";
import { TwoFactorSettings } from "@/components/settings/two-factor-settings";
import { getLinkedAccounts, requireSession } from "@/lib/session";
import { siteConfig } from "@/lib/site";
import { SECURITY_SETTINGS_PATH } from "@/lib/two-factor";

export const metadata: Metadata = {
  title: `Security · ${siteConfig.name}`,
};

const linkClass =
  "rounded-sm text-sm font-medium text-zinc-900 underline focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:text-zinc-100";

/**
 * Two-factor authentication settings: turn it on (password, QR code, one
 * code from the app), make new backup codes, or turn it off. Every change
 * goes to Better Auth, which checks the session and the password again.
 */
export default async function SecuritySettingsPage() {
  const { user } = await requireSession({
    callbackURL: SECURITY_SETTINGS_PATH,
  });
  const accounts = await getLinkedAccounts();
  const hasPassword = accounts.some(
    (account) => account.providerId === "credential",
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href="/settings" className={linkClass}>
          Back to settings
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">
          Two-factor authentication
        </h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          Ask for a code from an authenticator app after your password, so a
          stolen password alone is not enough to sign in.
        </p>
      </div>
      <TwoFactorSettings
        enabled={user.twoFactorEnabled === true}
        hasPassword={hasPassword}
      />
    </div>
  );
}
