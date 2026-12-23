"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ResendVerificationForm } from "@/components/auth/resend-verification-form";
import { submitButtonClass } from "@/components/auth/form-field";
import {
  verifyEmailState,
  type VerifyEmailState,
} from "@/lib/email-verification";

const copy: Record<VerifyEmailState, { title: string; body: string }> = {
  pending: {
    title: "Check your inbox",
    body: "We sent a verification link to your email address. Open it to finish creating your account, then sign in.",
  },
  verified: {
    title: "Email verified",
    body: "Your email address is confirmed. You can sign in now.",
  },
  expired: {
    title: "This link has expired",
    body: "Verification links work for one hour. Enter your email to get a new one.",
  },
  invalid: {
    title: "This link is not valid",
    body: "The link may be incomplete or already replaced by a newer one. Enter your email to get a new one.",
  },
};

/**
 * The body of `/verify-email`. Reads the outcome from the query string that
 * Better Auth's verify endpoint redirects with (see `verifyEmailState`).
 * Render inside `<Suspense>`: it reads search params on the client.
 */
export function VerifyEmailStatus() {
  const state = verifyEmailState(useSearchParams());
  const { title, body } = copy[state];

  return (
    <div className="flex flex-col gap-6" data-state={state}>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">{body}</p>
      </div>
      {state === "verified" ? (
        <Link href="/sign-in" className={`${submitButtonClass} text-center`}>
          Sign in
        </Link>
      ) : (
        <>
          {state === "pending" ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Didn&apos;t get it? Check your spam folder, or send a new link.
            </p>
          ) : null}
          <ResendVerificationForm />
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Already verified?{" "}
            <Link
              href="/sign-in"
              className="font-medium text-zinc-900 underline dark:text-zinc-100"
            >
              Sign in
            </Link>
          </p>
        </>
      )}
    </div>
  );
}
