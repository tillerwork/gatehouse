"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/auth/form-field";
import { LastUsedMarker } from "@/components/auth/last-used-marker";
import { useTranslator } from "@/components/i18n/i18n-provider";
import { authClient } from "@/lib/auth-client";
import {
  authErrorMessage,
  callbackURLFromSearch,
  validateEmail,
} from "@/lib/auth-validation";
import {
  EMAIL_OTP_LENGTH,
  EMAIL_OTP_SIGN_IN_TYPE,
  EMAIL_OTP_TTL_SECONDS,
  emailOtpErrorMessage,
  needsNewEmailOtp,
  normalizeEmailOtp,
  validateEmailOtp,
} from "@/lib/email-otp";

const VALID_MINUTES = Math.round(EMAIL_OTP_TTL_SECONDS / 60);

const CODE_FIELD_ID = "email-otp-code";

const secondaryButtonClass =
  "rounded-md border border-zinc-300 px-4 py-2 font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900 dark:focus-visible:ring-offset-zinc-950";

const linkButtonClass =
  "text-sm font-medium text-zinc-900 underline disabled:cursor-not-allowed disabled:opacity-60 dark:text-zinc-100";

/**
 * "Email me a code": signs in with a one-time code sent by email (see
 * `email-otp.ts`), in two steps.
 *
 * 1. The email step asks Better Auth to send a sign-in code. The answer is
 *    the same whether or not the address has an account (the server answers
 *    the same way too), so the form moves on to the code step either way
 *    and cannot be used to find out who has signed up.
 * 2. The code step takes the code (`autocomplete="one-time-code"`, so phones
 *    offer it from the email) and signs in, then goes to the page the user
 *    was trying to reach. From there the user can ask for a new code or go
 *    back and use another address.
 */
export function EmailOtpForm() {
  const router = useRouter();
  const translator = useTranslator();
  const { t } = translator;
  const [email, setEmail] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | undefined>();
  const [codeError, setCodeError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const [pending, setPending] = useState(false);

  // Move focus to the code field when the code step opens.
  useEffect(() => {
    if (email) document.getElementById(CODE_FIELD_ID)?.focus();
  }, [email]);

  async function sendCode(address: string): Promise<boolean> {
    try {
      const result = await authClient.emailOtp.sendVerificationOtp({
        email: address,
        type: EMAIL_OTP_SIGN_IN_TYPE,
      });
      if (result.error) {
        setFormError(authErrorMessage(result.error, translator));
        return false;
      }
      return true;
    } catch {
      setFormError(authErrorMessage(null, translator));
      return false;
    }
  }

  async function handleEmailSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const value = String(new FormData(form).get("email") ?? "").trim();

    const error = validateEmail(value, translator);
    setEmailError(error);
    setFormError(null);
    if (error) {
      const field = form.elements.namedItem("email");
      if (field instanceof HTMLElement) field.focus();
      return;
    }

    setPending(true);
    const sent = await sendCode(value);
    setPending(false);
    if (sent) {
      setResent(false);
      setCodeError(undefined);
      setEmail(value);
    }
  }

  async function handleCodeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !email) return;
    const form = event.currentTarget;
    const code = String(new FormData(form).get("code") ?? "");

    const error = validateEmailOtp(code, translator);
    setCodeError(error);
    setFormError(null);
    if (error) {
      const field = form.elements.namedItem("code");
      if (field instanceof HTMLElement) field.focus();
      return;
    }

    setPending(true);
    try {
      const { error: signInError } = await authClient.signIn.emailOtp({
        email,
        otp: normalizeEmailOtp(code),
      });
      if (signInError) {
        setFormError(
          emailOtpErrorMessage(signInError, translator) ??
            authErrorMessage(signInError, translator),
        );
        if (needsNewEmailOtp(signInError)) {
          const field = form.elements.namedItem("code");
          if (field instanceof HTMLInputElement) field.value = "";
        }
        setPending(false);
        return;
      }
      // Stay pending while the next page loads, so the form can't resubmit.
      router.push(callbackURLFromSearch(window.location.search));
    } catch {
      setFormError(authErrorMessage(null, translator));
      setPending(false);
    }
  }

  async function handleResend() {
    if (pending || !email) return;
    setFormError(null);
    setCodeError(undefined);
    setResent(false);
    setPending(true);
    const sent = await sendCode(email);
    setPending(false);
    if (sent) setResent(true);
  }

  function handleChangeEmail() {
    if (pending) return;
    setEmail(null);
    setFormError(null);
    setCodeError(undefined);
    setResent(false);
  }

  if (!email) {
    return (
      <form
        noValidate
        onSubmit={handleEmailSubmit}
        aria-busy={pending}
        aria-labelledby="email-otp-heading"
        className="flex flex-col gap-4"
      >
        <h2 id="email-otp-heading" className="text-base font-medium">
          {t("emailOtp.heading")}
        </h2>
        <FormError message={formError} focusOnShow />
        <FormField
          id="email-otp-email"
          name="email"
          label={t("common.email")}
          type="email"
          autoComplete="email"
          inputMode="email"
          hint={t("emailOtp.emailHint", { length: EMAIL_OTP_LENGTH })}
          required
          error={emailError}
        />
        <LastUsedMarker option="email-otp">
          {(describedBy) => (
            <SubmitButton
              pending={pending}
              pendingLabel={t("common.sending")}
              className={secondaryButtonClass}
              describedBy={describedBy}
            >
              {t("emailOtp.submit")}
            </SubmitButton>
          )}
        </LastUsedMarker>
      </form>
    );
  }

  return (
    <form
      noValidate
      onSubmit={handleCodeSubmit}
      aria-busy={pending}
      aria-labelledby="email-otp-heading"
      className="flex flex-col gap-4"
    >
      <h2 id="email-otp-heading" className="text-base font-medium">
        {t("emailOtp.codeHeading")}
      </h2>
      <div role="status" aria-live="polite">
        <div className="flex flex-col gap-1 text-sm text-zinc-600 dark:text-zinc-400">
          <p className="font-medium text-zinc-900 dark:text-zinc-100">
            {resent ? t("emailOtp.resent") : t("common.checkInbox")}
          </p>
          <p>
            {t("emailOtp.sent", {
              email,
              length: EMAIL_OTP_LENGTH,
              minutes: VALID_MINUTES,
            })}
          </p>
        </div>
      </div>
      <FormError message={formError} focusOnShow />
      <FormField
        id={CODE_FIELD_ID}
        name="code"
        label={t("emailOtp.codeLabel")}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        autoCapitalize="none"
        spellCheck={false}
        required
        error={codeError}
      />
      <SubmitButton pending={pending} pendingLabel={t("common.signingIn")}>
        {t("common.signIn")}
      </SubmitButton>
      <div className="flex flex-wrap gap-4">
        <button
          type="button"
          onClick={handleResend}
          disabled={pending}
          className={linkButtonClass}
        >
          {t("emailOtp.resend")}
        </button>
        <button
          type="button"
          onClick={handleChangeEmail}
          disabled={pending}
          className={linkButtonClass}
        >
          {t("emailOtp.changeEmail")}
        </button>
      </div>
    </form>
  );
}
