"use client";

import { useState, type FormEvent } from "react";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/auth/form-field";
import { useTranslator } from "@/components/i18n/i18n-provider";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage, validateEmail } from "@/lib/auth-validation";
import { RESET_PASSWORD_PATH } from "@/lib/password-reset";

/**
 * Asks for a password reset link. The confirmation is the same whether or
 * not the address has an account (the server answers the same way too), so
 * the form cannot be used to find out who has signed up.
 */
export function ForgotPasswordForm() {
  const translator = useTranslator();
  const { t } = translator;
  const [emailError, setEmailError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const email = String(new FormData(form).get("email") ?? "").trim();

    const error = validateEmail(email, translator);
    setEmailError(error);
    setFormError(null);
    setSent(false);
    if (error) {
      const field = form.elements.namedItem("email");
      if (field instanceof HTMLElement) field.focus();
      return;
    }

    setPending(true);
    try {
      // The server pins the link's callback to /reset-password anyway.
      const result = await authClient.requestPasswordReset({
        email,
        redirectTo: RESET_PASSWORD_PATH,
      });
      if (result.error) {
        setFormError(authErrorMessage(result.error, translator));
      } else {
        setSent(true);
      }
    } catch {
      setFormError(authErrorMessage(null, translator));
    } finally {
      setPending(false);
    }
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
        id="forgot-password-email"
        name="email"
        label={t("common.email")}
        type="email"
        autoComplete="email"
        inputMode="email"
        required
        error={emailError}
      />
      <SubmitButton pending={pending} pendingLabel={t("common.sending")}>
        {t("forgotPassword.submit")}
      </SubmitButton>
      <div role="status" aria-live="polite">
        {sent ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {t("forgotPassword.sent")}
          </p>
        ) : null}
      </div>
    </form>
  );
}
