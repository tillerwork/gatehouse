"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormError } from "@/components/auth/form-field";
import { LastUsedMarker } from "@/components/auth/last-used-marker";
import { usePasskeySupport } from "@/components/auth/use-passkey-support";
import { useTranslator } from "@/components/i18n/i18n-provider";
import { authClient } from "@/lib/auth-client";
import { callbackURLFromSearch } from "@/lib/auth-validation";
import { isPasskeyCancelled, passkeyErrorMessage } from "@/lib/passkey";

const buttonClass =
  "rounded-md border border-zinc-300 px-4 py-2 font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900 dark:focus-visible:ring-offset-zinc-950";

/**
 * "Sign in with a passkey" on `/sign-in`. Shown only once the page knows the
 * browser supports passkeys (after the first render). The browser lets the
 * user pick one of their passkeys for this site; Better Auth checks the
 * signed answer and signs them in, and the button then goes to the same
 * page the password form would. A passkey needs no two-factor code: the
 * device already checked the user's fingerprint, face or PIN (see
 * `passkey.ts`).
 */
export function PasskeySignIn() {
  const router = useRouter();
  const supported = usePasskeySupport();
  const translator = useTranslator();
  const { t } = translator;
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!supported) return null;

  async function handleClick() {
    if (pending) return;
    setPending(true);
    setError(null);
    setStatus(null);
    try {
      const result = await authClient.signIn.passkey();
      if (result?.error) {
        if (isPasskeyCancelled(result.error)) {
          setStatus(t("passkey.cancelled"));
        } else {
          setError(passkeyErrorMessage(result.error, translator));
        }
        setPending(false);
        return;
      }
      // Stay pending while the next page loads, so it can't run twice.
      router.push(callbackURLFromSearch(window.location.search));
    } catch {
      setError(passkeyErrorMessage(null, translator));
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <FormError message={error} />
      <LastUsedMarker option="passkey">
        {(describedBy) => (
          <button
            type="button"
            className={buttonClass}
            disabled={pending}
            aria-describedby={describedBy}
            onClick={handleClick}
          >
            {pending ? t("passkey.waiting") : t("passkey.signIn")}
          </button>
        )}
      </LastUsedMarker>
      <div
        role="status"
        aria-live="polite"
        className="text-sm text-zinc-600 dark:text-zinc-400"
      >
        {status}
      </div>
    </div>
  );
}
