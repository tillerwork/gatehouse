import type { Metadata } from "next";
import { TwoFactorForm } from "@/components/auth/two-factor-form";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: `Two-factor authentication · ${siteConfig.name}`,
};

/**
 * The second sign-in step. The sign-in form sends users with 2FA on here
 * (with the `callbackURL` they started with) after a correct password.
 * Signed-in users are sent on by `proxy.ts`; opening it without a pending
 * sign-in just gets an "expired" answer from Better Auth.
 */
export default function TwoFactorPage() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          Two-factor authentication
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Enter the code from your authenticator app to finish signing in.
        </p>
      </div>
      <TwoFactorForm />
    </div>
  );
}
