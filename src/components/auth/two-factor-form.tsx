"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/auth/form-field";
import { useTranslator } from "@/components/i18n/i18n-provider";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage, callbackURLFromSearch } from "@/lib/auth-validation";
import { SIGN_IN_PATH } from "@/lib/route-protection";
import {
  TOTP_DIGITS,
  isTwoFactorSignInExpired,
  normalizeTotpCode,
  twoFactorErrorMessage,
  validateBackupCode,
  validateTotpCode,
} from "@/lib/two-factor";

type Mode = "totp" | "backup";

const linkClass =
  "rounded-sm font-medium text-zinc-900 underline focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:text-zinc-100";

/**
 * The second sign-in step for users with 2FA on: a code from their
 * authenticator app, or one of their backup codes. The pending sign-in lives
 * in Better Auth's short-lived `two_factor` cookie, so this form only sends
 * the code; on success Better Auth sets the session cookie and the user goes
 * on to the page they asked for.
 */
export function TwoFactorForm() {
  const router = useRouter();
  const translator = useTranslator();
  const { t } = translator;
  const [mode, setMode] = useState<Mode>("totp");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [pending, setPending] = useState(false);

  function switchMode(next: Mode) {
    setMode(next);
    setFieldError(undefined);
    setFormError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const raw = String(new FormData(form).get("code") ?? "");

    const error =
      mode === "totp"
        ? validateTotpCode(raw, translator)
        : validateBackupCode(raw, translator);
    setFieldError(error);
    setFormError(null);
    if (error) {
      const input = form.elements.namedItem("code");
      if (input instanceof HTMLElement) input.focus();
      return;
    }

    setPending(true);
    try {
      const { error: apiError } =
        mode === "totp"
          ? await authClient.twoFactor.verifyTotp({
              code: normalizeTotpCode(raw),
            })
          : await authClient.twoFactor.verifyBackupCode({ code: raw.trim() });
      if (apiError) {
        setFormError(twoFactorErrorMessage(apiError, translator));
        setExpired(isTwoFactorSignInExpired(apiError));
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

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      aria-busy={pending}
      className="flex flex-col gap-4"
    >
      <FormError message={formError} focusOnShow />
      {expired ? (
        <p className="text-sm">
          <Link href={SIGN_IN_PATH} className={linkClass}>
            {t("twoFactor.backToSignIn")}
          </Link>
        </p>
      ) : null}
      {mode === "totp" ? (
        <FormField
          key="totp"
          id="two-factor-code"
          name="code"
          label={t("twoFactor.codeLabel")}
          hint={t("twoFactor.codeHint", { digits: TOTP_DIGITS })}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={TOTP_DIGITS + 2}
          autoFocus
          required
          error={fieldError}
        />
      ) : (
        <FormField
          key="backup"
          id="two-factor-backup-code"
          name="code"
          label={t("twoFactor.backupCodeLabel")}
          hint={t("twoFactor.backupCodeHint")}
          type="text"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          autoFocus
          required
          error={fieldError}
        />
      )}
      <SubmitButton pending={pending} pendingLabel={t("twoFactor.pending")}>
        {t("twoFactor.submit")}
      </SubmitButton>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {mode === "totp" ? (
          <>
            {t("twoFactor.noAppAccess")}{" "}
            <button
              type="button"
              className={linkClass}
              onClick={() => switchMode("backup")}
            >
              {t("twoFactor.useBackupCode")}
            </button>
          </>
        ) : (
          <button
            type="button"
            className={linkClass}
            onClick={() => switchMode("totp")}
          >
            {t("twoFactor.useApp")}
          </button>
        )}
      </p>
    </form>
  );
}
