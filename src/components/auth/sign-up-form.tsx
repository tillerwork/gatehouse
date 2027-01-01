"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  FormError,
  FormField,
  SubmitButton,
  focusFirstError,
} from "@/components/auth/form-field";
import { useTranslator } from "@/components/i18n/i18n-provider";
import { authClient } from "@/lib/auth-client";
import { VERIFY_EMAIL_PATH } from "@/lib/email-verification";
import {
  authErrorMessage,
  callbackURLFromSearch,
  hasErrors,
  validateSignUp,
  type FieldErrors,
  type SignUpValues,
} from "@/lib/auth-validation";
import { passwordPolicy } from "@/lib/password-policy";

const FIELD_ORDER = ["name", "email", "password", "confirmPassword"] as const;

export function SignUpForm() {
  const router = useRouter();
  const translator = useTranslator();
  const { t } = translator;
  const [errors, setErrors] = useState<FieldErrors<SignUpValues>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const values: SignUpValues = {
      name: String(data.get("name") ?? ""),
      email: String(data.get("email") ?? ""),
      password: String(data.get("password") ?? ""),
      confirmPassword: String(data.get("confirmPassword") ?? ""),
    };

    const fieldErrors = validateSignUp(values, translator);
    setErrors(fieldErrors);
    setFormError(null);
    if (hasErrors(fieldErrors)) {
      focusFirstError(form, FIELD_ORDER, fieldErrors);
      return;
    }

    setPending(true);
    try {
      const { data, error } = await authClient.signUp.email({
        name: values.name.trim(),
        email: values.email.trim(),
        password: values.password,
      });
      if (error) {
        setFormError(authErrorMessage(error, translator));
        setPending(false);
        return;
      }
      // Email verification is required, so sign-up returns no session token
      // and the user first has to open the emailed link. Stay pending while
      // the next page loads, so the form can't resubmit.
      router.push(
        data?.token
          ? callbackURLFromSearch(window.location.search)
          : VERIFY_EMAIL_PATH,
      );
    } catch {
      setFormError(authErrorMessage(null, translator));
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
        id="sign-up-name"
        name="name"
        label={t("signUp.nameLabel")}
        type="text"
        autoComplete="name"
        required
        error={errors.name}
      />
      <FormField
        id="sign-up-email"
        name="email"
        label={t("common.email")}
        type="email"
        autoComplete="email"
        inputMode="email"
        required
        error={errors.email}
      />
      <FormField
        id="sign-up-password"
        name="password"
        label={t("common.password")}
        type="password"
        autoComplete="new-password"
        required
        hint={t("common.passwordHint", { min: passwordPolicy.minLength })}
        error={errors.password}
      />
      <FormField
        id="sign-up-confirm-password"
        name="confirmPassword"
        label={t("signUp.confirmPasswordLabel")}
        type="password"
        autoComplete="new-password"
        required
        error={errors.confirmPassword}
      />
      <SubmitButton pending={pending} pendingLabel={t("signUp.pending")}>
        {t("signUp.submit")}
      </SubmitButton>
    </form>
  );
}
