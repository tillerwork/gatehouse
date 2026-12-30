import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChangeEmailForm } from "@/components/settings/change-email-form";
import { ChangeEmailNotice } from "@/components/settings/change-email-notice";
import { ProfileForm } from "@/components/settings/profile-form";
import { UsernameForm } from "@/components/settings/username-form";
import { PROFILE_SETTINGS_PATH } from "@/lib/change-email";
import { requireSession } from "@/lib/session";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: `Profile · ${siteConfig.name}`,
};

const linkClass =
  "rounded-sm text-sm font-medium text-zinc-900 underline focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:text-zinc-100";

/**
 * Profile settings: edit the display name and avatar (`ProfileForm`, rules
 * in `profile.ts`), set the username used to sign in (`UsernameForm`, rules
 * in `username.ts`) and change the account's email address. Change-email
 * links land here (`?email=changed`, with an `error` when the link was bad),
 * and `ChangeEmailNotice` says how it went. The flow is in `change-email.ts`.
 */
export default async function ProfileSettingsPage() {
  const { user } = await requireSession({ callbackURL: PROFILE_SETTINGS_PATH });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href="/settings" className={linkClass}>
          Back to settings
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          The details your account is known by.
        </p>
      </div>
      <Suspense fallback={null}>
        <ChangeEmailNotice />
      </Suspense>
      <ProfileForm
        email={user.email}
        name={user.name ?? ""}
        image={user.image ?? null}
      />
      <UsernameForm username={user.username ?? null} />
      <ChangeEmailForm currentEmail={user.email} />
    </div>
  );
}
