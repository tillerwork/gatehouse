import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AddAccountNotice } from "@/components/auth/add-account-notice";
import { EmailOtpForm } from "@/components/auth/email-otp-form";
import { MagicLinkForm } from "@/components/auth/magic-link-form";
import { MagicLinkNotice } from "@/components/auth/magic-link-notice";
import { PasskeySignIn } from "@/components/auth/passkey-sign-in";
import { SignInForm } from "@/components/auth/sign-in-form";
import { SocialSignIn } from "@/components/auth/social-sign-in";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: `Sign in · ${siteConfig.name}`,
};

export default function SignInPage() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Welcome back. Sign in to your account.
        </p>
      </div>
      <Suspense fallback={null}>
        <AddAccountNotice />
      </Suspense>
      <Suspense fallback={null}>
        <MagicLinkNotice />
      </Suspense>
      <Suspense fallback={null}>
        <SocialSignIn />
      </Suspense>
      <PasskeySignIn />
      <SignInForm />
      <div
        role="separator"
        className="flex items-center gap-3 text-sm text-zinc-600 dark:text-zinc-400"
      >
        <span className="h-px flex-1 bg-zinc-300 dark:bg-zinc-700" />
        or
        <span className="h-px flex-1 bg-zinc-300 dark:bg-zinc-700" />
      </div>
      <MagicLinkForm />
      <EmailOtpForm />
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        No account yet?{" "}
        <Link
          href="/sign-up"
          className="font-medium text-zinc-900 underline dark:text-zinc-100"
        >
          Create one
        </Link>
      </p>
    </div>
  );
}
