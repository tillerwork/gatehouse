"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ResendVerificationForm } from "@/components/auth/resend-verification-form";
import { submitButtonClass } from "@/components/auth/form-field";
import { useTranslator } from "@/components/i18n/i18n-provider";
import {
  verifyEmailState,
  type VerifyEmailState,
} from "@/lib/email-verification";
import type { MessageKey } from "@/lib/i18n/translator";

const copy: Record<VerifyEmailState, { title: MessageKey; body: MessageKey }> =
  {
    pending: {
      title: "verifyEmail.pendingTitle",
      body: "verifyEmail.pendingBody",
    },
    verified: {
      title: "verifyEmail.verifiedTitle",
      body: "verifyEmail.verifiedBody",
    },
    expired: {
      title: "verifyEmail.expiredTitle",
      body: "verifyEmail.expiredBody",
    },
    invalid: {
      title: "verifyEmail.invalidTitle",
      body: "verifyEmail.invalidBody",
    },
  };

/**
 * The body of `/verify-email`. Reads the outcome from the query string that
 * Better Auth's verify endpoint redirects with (see `verifyEmailState`).
 * Render inside `<Suspense>`: it reads search params on the client.
 */
export function VerifyEmailStatus() {
  const state = verifyEmailState(useSearchParams());
  const { t } = useTranslator();
  const { title, body } = copy[state];

  return (
    <div className="flex flex-col gap-6" data-state={state}>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t(title)}</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">{t(body)}</p>
      </div>
      {state === "verified" ? (
        <Link href="/sign-in" className={`${submitButtonClass} text-center`}>
          {t("common.signIn")}
        </Link>
      ) : (
        <>
          {state === "pending" ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {t("verifyEmail.noEmail")}
            </p>
          ) : null}
          <ResendVerificationForm />
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {t("verifyEmail.alreadyVerified")}{" "}
            <Link
              href="/sign-in"
              className="font-medium text-zinc-900 underline dark:text-zinc-100"
            >
              {t("common.signIn")}
            </Link>
          </p>
        </>
      )}
    </div>
  );
}
