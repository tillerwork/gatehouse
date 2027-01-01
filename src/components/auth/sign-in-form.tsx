"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  FormError,
  FormField,
  SubmitButton,
  focusFirstError,
} from "@/components/auth/form-field";
import { LastUsedMarker } from "@/components/auth/last-used-marker";
import { useTranslator } from "@/components/i18n/i18n-provider";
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
import { isAddAccountSearch, withAddAccount } from "@/lib/multi-session";
import { FORGOT_PASSWORD_PATH } from "@/lib/password-reset";
import { isTwoFactorRedirect, twoFactorPageURL } from "@/lib/two-factor";
import { isInvalidCredentials, signInIdentifier } from "@/lib/username";

const FIELD_ORDER = ["identifier", "password"] as const;

/**
 * Signs in with an email or a username (one field, see `signInIdentifier`)
 * and a password: `authClient.signIn.email` for an email,
 * `authClient.signIn.username` otherwise. A wrong password and an unknown
 * email or username get the same message either way.
 */
export function SignInForm() {
  const router = useRouter();
  const translator = useTranslator();
  const { t } = translator;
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
      identifier: String(data.get("identifier") ?? ""),
      password: String(data.get("password") ?? ""),
    };

    const fieldErrors = validateSignIn(values, translator);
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
      const identifier = signInIdentifier(values.identifier);
      const { data, error } =
        identifier.kind === "email"
          ? await authClient.signIn.email({
              email: identifier.email,
              password: values.password,
            })
          : await authClient.signIn.username({
              username: identifier.username,
              password: values.password,
            });
      if (error) {
        setFormError(
          isInvalidCredentials(error)
            ? t("error.invalidCredentials")
            : authErrorMessage(error, translator),
        );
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
        // When adding an account, the code step stays in that mode so the
        // proxy lets the signed-in user reach it.
        const codeStep = twoFactorPageURL(callbackURL);
        router.push(
          isAddAccountSearch(window.location.search)
            ? withAddAccount(codeStep)
            : codeStep,
        );
        return;
      }
      router.push(callbackURL);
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
      {unverified ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {t("signIn.noVerificationEmail")}{" "}
          <Link
            href={VERIFY_EMAIL_PATH}
            className="font-medium text-zinc-900 underline dark:text-zinc-100"
          >
            {t("signIn.resendVerification")}
          </Link>
        </p>
      ) : null}
      <FormField
        id="sign-in-identifier"
        name="identifier"
        label={t("signIn.identifierLabel")}
        type="text"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        required
        error={errors.identifier}
      />
      <FormField
        id="sign-in-password"
        name="password"
        label={t("common.password")}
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
          {t("signIn.forgotPassword")}
        </Link>
      </p>
      <LastUsedMarker option="password">
        {(describedBy) => (
          <SubmitButton
            pending={pending}
            pendingLabel={t("common.signingIn")}
            describedBy={describedBy}
          >
            {t("common.signIn")}
          </SubmitButton>
        )}
      </LastUsedMarker>
    </form>
  );
}
