"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { unlinkSignInMethod } from "@/app/settings/accounts/actions";
import { FormError } from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-validation";
import {
  LAST_SIGN_IN_METHOD_MESSAGE,
  linkErrorMessage,
  type ManagedSignInMethod,
} from "@/lib/sign-in-methods";
import type { SocialProvider } from "@/lib/social-providers";

/** Where linking returns to, after success or failure. */
export const ACCOUNTS_SETTINGS_PATH = "/settings/accounts";

const buttonClass =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900";

/**
 * The user's sign-in methods with a Link or Unlink button for each social
 * provider that is switched on (see `manageSignInMethods`). Linking goes
 * through the provider's OAuth flow and comes back here; unlinking calls the
 * `unlinkSignInMethod` server action, which re-checks everything. The last
 * remaining method cannot be unlinked, and the page says why.
 */
export function SignInMethodsManager({
  methods,
}: {
  methods: readonly ManagedSignInMethod[];
}) {
  const searchParams = useSearchParams();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const message = error ?? linkErrorMessage(searchParams.get("error"));
  const lastMethodLeft = methods.some(
    (method) => method.action === "unlink" && !method.canUnlink,
  );

  async function link(provider: SocialProvider) {
    if (pending) return;
    setPending(provider);
    setError(null);
    try {
      const { error } = await authClient.linkSocial({
        provider,
        callbackURL: ACCOUNTS_SETTINGS_PATH,
        errorCallbackURL: ACCOUNTS_SETTINGS_PATH,
      });
      if (error) {
        setError(authErrorMessage(error));
        setPending(null);
      }
      // On success the browser is leaving for the provider; stay pending.
    } catch {
      setError(authErrorMessage(null));
      setPending(null);
    }
  }

  async function unlink(providerId: string) {
    if (pending) return;
    setPending(providerId);
    setError(null);
    try {
      const result = await unlinkSignInMethod(providerId);
      if (!result.ok) setError(result.error);
    } catch {
      setError(authErrorMessage(null));
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <FormError message={message} />
      <ul
        className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800"
        aria-busy={pending !== null}
      >
        {methods.map((method) => (
          <li
            key={method.providerId}
            data-provider={method.providerId}
            className="flex flex-wrap items-center justify-between gap-4 py-3 text-sm"
          >
            <div className="flex flex-col gap-0.5">
              <span className="font-medium">{method.label}</span>
              <span className="text-zinc-600 dark:text-zinc-400">
                {method.linked ? "Linked" : "Not linked"}
              </span>
            </div>
            {method.action === "link" ? (
              <button
                type="button"
                className={buttonClass}
                disabled={pending !== null}
                onClick={() => link(method.providerId as SocialProvider)}
              >
                {pending === method.providerId
                  ? `Redirecting to ${method.label}…`
                  : `Link ${method.label}`}
              </button>
            ) : null}
            {method.action === "unlink" ? (
              <button
                type="button"
                className={buttonClass}
                disabled={pending !== null || !method.canUnlink}
                aria-describedby={
                  method.canUnlink ? undefined : "last-sign-in-method"
                }
                onClick={() => unlink(method.providerId)}
              >
                {pending === method.providerId
                  ? "Unlinking…"
                  : `Unlink ${method.label}`}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {lastMethodLeft ? (
        <p
          id="last-sign-in-method"
          className="text-sm text-zinc-600 dark:text-zinc-400"
        >
          {LAST_SIGN_IN_METHOD_MESSAGE}
        </p>
      ) : null}
    </div>
  );
}
