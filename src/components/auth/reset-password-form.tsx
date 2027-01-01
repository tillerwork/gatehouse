"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  FormError,
  FormField,
  SubmitButton,
  focusFirstError,
  submitButtonClass,
} from "@/components/auth/form-field";
import { useTranslator } from "@/components/i18n/i18n-provider";
import { authClient } from "@/lib/auth-client";
import {
  INVALID_TOKEN,
  authErrorMessage,
  hasErrors,
  validateResetPassword,
  type FieldErrors,
  type ResetPasswordValues,
} from "@/lib/auth-validation";
import { FORGOT_PASSWORD_PATH } from "@/lib/password-reset";
import { passwordPolicy } from "@/lib/password-policy";

const FIELD_ORDER = ["password", "confirmPassword"] as const;

const linkClass = "font-medium text-zinc-900 underline dark:text-zinc-100";

type Outcome = "form" | "done" | "invalid";

/**
 * Sets a new password with the token from the emailed link. On success the
 * server has revoked every session, so the user is sent to sign in again.
 * A token that is unknown, used or expired gets a link to ask for a new one.
 */
export function ResetPasswordForm({ token }: { token: string }) {
  const translator = useTranslator();
  const { t } = translator;
  const [errors, setErrors] = useState<FieldErrors<ResetPasswordValues>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome>("form");
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const values: ResetPasswordValues = {
      password: String(data.get("password") ?? ""),
      confirmPassword: String(data.get("confirmPassword") ?? ""),
    };

    const fieldErrors = validateResetPassword(values, translator);
    setErrors(fieldErrors);
    setFormError(null);
    if (hasErrors(fieldErrors)) {
      focusFirstError(form, FIELD_ORDER, fieldErrors);
      return;
    }

    setPending(true);
    try {
      const { error } = await authClient.resetPassword({
        newPassword: values.password,
        token,
      });
      if (error) {
        if (error.code === INVALID_TOKEN) {
          setOutcome("invalid");
        } else {
          setFormError(authErrorMessage(error, translator));
        }
        return;
      }
      setOutcome("done");
    } catch {
      setFormError(authErrorMessage(null, translator));
    } finally {
      setPending(false);
    }
  }

  if (outcome === "done") {
    return (
      <div role="status" className="flex flex-col gap-4">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {t("resetPassword.done")}
        </p>
        <Link href="/sign-in" className={`${submitButtonClass} text-center`}>
          {t("common.signIn")}
        </Link>
      </div>
    );
  }

  if (outcome === "invalid") {
    return (
      <div role="alert" className="flex flex-col gap-4">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {t("resetPassword.linkExpired")}{" "}
          <Link href={FORGOT_PASSWORD_PATH} className={linkClass}>
            {t("resetPassword.askForNewLink")}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      aria-busy={pending}
      className="flex flex-col gap-4"
    >
      <FormError message={formError} focusOnShow />
      <FormField
        id="reset-password-password"
        name="password"
        label={t("resetPassword.newPasswordLabel")}
        type="password"
        autoComplete="new-password"
        required
        hint={t("common.passwordHint", { min: passwordPolicy.minLength })}
        error={errors.password}
      />
      <FormField
        id="reset-password-confirm-password"
        name="confirmPassword"
        label={t("resetPassword.confirmPasswordLabel")}
        type="password"
        autoComplete="new-password"
        required
        error={errors.confirmPassword}
      />
      <SubmitButton pending={pending} pendingLabel={t("resetPassword.pending")}>
        {t("resetPassword.submit")}
      </SubmitButton>
    </form>
  );
}
