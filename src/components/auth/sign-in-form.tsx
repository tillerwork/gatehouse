"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  FormError,
  FormField,
  focusFirstError,
  submitButtonClass,
} from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import {
  authErrorMessage,
  callbackURLFromSearch,
  hasErrors,
  isEmailNotVerified,
  validateSignIn,
  type FieldErrors,
  type SignInValues,
} from "@/lib/auth-validation";
import { VERIFY_EMAIL_PATH } from "@/lib/email-verification";
import { FORGOT_PASSWORD_PATH } from "@/lib/password-reset";
import { isTwoFactorRedirect, twoFactorPageURL } from "@/lib/two-factor";

const FIELD_ORDER = ["email", "password"] as const;

export function SignInForm() {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors<SignInValues>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const values: SignInValues = {
      email: String(data.get("email") ?? ""),
      password: String(data.get("password") ?? ""),
    };

    const fieldErrors = validateSignIn(values);
    setErrors(fieldErrors);
    setFormError(null);
    setUnverified(false);
    if (hasErrors(fieldErrors)) {
      focusFirstError(form, FIELD_ORDER, fieldErrors);
      return;
    }

    setPending(true);
    try {
      // No `callbackURL` is sent: the client would then navigate with a full
      // page load. We navigate ourselves, to an already-sanitized path.
      const { data, error } = await authClient.signIn.email({
        email: values.email.trim(),
        password: values.password,
      });
      if (error) {
        setFormError(authErrorMessage(error));
        // Only sent after a correct password, so it reveals nothing new.
        setUnverified(isEmailNotVerified(error));
        setPending(false);
        return;
      }
      const callbackURL = callbackURLFromSearch(window.location.search);
      // Stay pending while the next page loads, so the form can't resubmit.
      if (isTwoFactorRedirect(data)) {
        // The password was right but 2FA is on: no session yet. The next
        // step asks for the code, then goes on to the same destination.
        router.push(twoFactorPageURL(callbackURL));
        return;
      }
      router.push(callbackURL);
    } catch {
      setFormError(authErrorMessage(null));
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
      <FormError message={formError} />
      {unverified ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No email?{" "}
          <Link
            href={VERIFY_EMAIL_PATH}
            className="font-medium text-zinc-900 underline dark:text-zinc-100"
          >
            Send a new verification link
          </Link>
        </p>
      ) : null}
      <FormField
        id="sign-in-email"
        name="email"
        label="Email"
        type="email"
        autoComplete="email"
        inputMode="email"
        required
        error={errors.email}
      />
      <FormField
        id="sign-in-password"
        name="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        required
        error={errors.password}
      />
      <p className="-mt-2 text-sm">
        <Link
          href={FORGOT_PASSWORD_PATH}
          className="font-medium text-zinc-900 underline dark:text-zinc-100"
        >
          Forgot your password?
        </Link>
      </p>
      <button type="submit" disabled={pending} className={submitButtonClass}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
