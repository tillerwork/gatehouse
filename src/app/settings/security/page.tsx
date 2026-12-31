import type { Metadata } from "next";
import Link from "next/link";
import { ChangePasswordForm } from "@/components/settings/change-password-form";
import {
  PasskeySettings,
  type PasskeyRow,
} from "@/components/settings/passkey-settings";
import { SecurityActivity } from "@/components/settings/security-activity";
import { TwoFactorSettings } from "@/components/settings/two-factor-settings";
import { SECURITY_LOG_LIMIT, toSecurityActivityRows } from "@/lib/security-log";
import {
  getLinkedAccounts,
  listPasskeys,
  listSecurityEvents,
  requireSession,
} from "@/lib/session";
import { formatSessionTime } from "@/lib/session-list";
import { FORGOT_PASSWORD_PATH } from "@/lib/password-reset";
import { siteConfig } from "@/lib/site";
import { SECURITY_SETTINGS_PATH } from "@/lib/two-factor";

export const metadata: Metadata = {
  title: `Security · ${siteConfig.name}`,
};

const linkClass =
  "rounded-sm text-sm font-medium text-zinc-900 underline focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:text-zinc-100";

/**
 * Security settings, in four sections:
 * - Password: change it (`ChangePasswordForm`, see `change-password.ts`).
 *   Users who only sign in with GitHub or Google have no password, so they
 *   get a hint to set one through the reset flow instead.
 * - Two-factor authentication: turn it on (password, QR code, one code from
 *   the app), make new backup codes, or turn it off.
 * - Passkeys: list them, add one with a name, or delete one (see
 *   `passkey.ts`).
 * - Recent activity: the user's last security events (sign-ins, password,
 *   email and two-factor changes, ended sessions, linked accounts), from
 *   `listSecurityEvents()`, which only returns the user's own (see
 *   `security-log.ts`).
 * Every change goes to Better Auth, which checks the session and the
 * password again.
 */
export default async function SecuritySettingsPage() {
  const { user } = await requireSession({
    callbackURL: SECURITY_SETTINGS_PATH,
  });
  const [accounts, passkeys, events] = await Promise.all([
    getLinkedAccounts(),
    listPasskeys(),
    listSecurityEvents(),
  ]);
  const activityRows = toSecurityActivityRows(events);
  const passkeyRows: PasskeyRow[] = passkeys.map((passkey) => ({
    id: passkey.id,
    label: passkey.label,
    addedAt: passkey.createdAt?.toISOString() ?? null,
    addedLabel: passkey.createdAt ? formatSessionTime(passkey.createdAt) : null,
    synced: passkey.synced,
  }));
  const hasPassword = accounts.some(
    (account) => account.providerId === "credential",
  );

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <Link href="/settings" className={linkClass}>
          Back to settings
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Security</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          Your password, two-factor authentication, passkeys and recent security
          activity.
        </p>
      </div>
      <section
        aria-labelledby="password-heading"
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1">
          <h2 id="password-heading" className="text-lg font-semibold">
            Password
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {hasPassword
              ? "Change the password you sign in with. You need your current password."
              : "You sign in with GitHub or Google only, so your account has no password to change."}
          </p>
        </div>
        {hasPassword ? (
          <ChangePasswordForm />
        ) : (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            To add one, use{" "}
            <Link href={FORGOT_PASSWORD_PATH} className={linkClass}>
              Forgot your password?
            </Link>{" "}
            with your email address. The link we send lets you set a password;
            setting it signs you out everywhere, so sign in again afterwards.
          </p>
        )}
      </section>
      <section
        aria-labelledby="two-factor-heading"
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1">
          <h2 id="two-factor-heading" className="text-lg font-semibold">
            Two-factor authentication
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Ask for a code from an authenticator app after your password, so a
            stolen password alone is not enough to sign in.
          </p>
        </div>
        <TwoFactorSettings
          enabled={user.twoFactorEnabled === true}
          hasPassword={hasPassword}
        />
      </section>
      <section
        aria-labelledby="passkeys-heading"
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1">
          <h2 id="passkeys-heading" className="text-lg font-semibold">
            Passkeys
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Sign in with your fingerprint, face or device PIN instead of a
            password. A passkey only works on this site, so it cannot be
            phished.
          </p>
        </div>
        <PasskeySettings rows={passkeyRows} />
      </section>
      <section
        aria-labelledby="activity-heading"
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1">
          <h2 id="activity-heading" className="text-lg font-semibold">
            Recent activity
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Your last {SECURITY_LOG_LIMIT} sign-ins and security changes. If you
            see something you did not do, change your password and sign out of
            your other devices.
          </p>
        </div>
        <SecurityActivity rows={activityRows} />
      </section>
    </div>
  );
}
