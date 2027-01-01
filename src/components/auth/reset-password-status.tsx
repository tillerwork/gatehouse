"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { submitButtonClass } from "@/components/auth/form-field";
import { useTranslator } from "@/components/i18n/i18n-provider";
import { FORGOT_PASSWORD_PATH, resetPasswordState } from "@/lib/password-reset";

/**
 * The body of `/reset-password`. Better Auth's link endpoint redirects here
 * with `?token=` for a good link or `?error=INVALID_TOKEN` for a bad one
 * (see `resetPasswordState`). Render inside `<Suspense>`: it reads search
 * params on the client.
 */
export function ResetPasswordStatus() {
  const result = resetPasswordState(useSearchParams());
  const { t } = useTranslator();

  if (result.state === "invalid") {
    return (
      <div className="flex flex-col gap-6" data-state="invalid">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("resetPassword.invalidTitle")}
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {t("resetPassword.invalidBody")}
          </p>
        </div>
        <Link
          href={FORGOT_PASSWORD_PATH}
          className={`${submitButtonClass} text-center`}
        >
          {t("resetPassword.askForNewLink")}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6" data-state="ready">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("resetPassword.title")}
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {t("resetPassword.subtitle")}
        </p>
      </div>
      <ResetPasswordForm token={result.token} />
    </div>
  );
}
