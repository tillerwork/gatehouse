import type { Metadata } from "next";
import Link from "next/link";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: `Forgot password · ${siteConfig.name}`,
};

/** Asks for the account's email and sends a reset link if it exists. */
export default function ForgotPasswordPage() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          Forgot your password?
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Enter your email and we will send you a link to choose a new one.
        </p>
      </div>
      <ForgotPasswordForm />
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Remembered it?{" "}
        <Link
          href="/sign-in"
          className="font-medium text-zinc-900 underline dark:text-zinc-100"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
