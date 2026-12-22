import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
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
        <SocialSignIn />
      </Suspense>
      <SignInForm />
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
