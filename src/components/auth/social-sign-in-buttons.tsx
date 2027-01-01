"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { FormError } from "@/components/auth/form-field";
import { LastUsedMarker } from "@/components/auth/last-used-marker";
import { useTranslator } from "@/components/i18n/i18n-provider";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage, callbackURLFromSearch } from "@/lib/auth-validation";
import { defaultTranslator, type Translator } from "@/lib/i18n/translator";
import { isMagicLinkError } from "@/lib/magic-link";
import {
  socialProviderLabels,
  type SocialProvider,
} from "@/lib/social-providers";

/**
 * The message for an `?error=` code that Better Auth appends when it sends
 * the user back from a failed OAuth sign-in. Codes are not shown verbatim:
 * they come from the URL, so anyone could put text there.
 */
export function oauthErrorMessage(
  code: string | null,
  { t }: Translator = defaultTranslator,
): string | null {
  if (!code) return null;
  if (code === "access_denied") return t("social.cancelled");
  return t("social.failed");
}

const socialButtonClass =
  "rounded-md border border-zinc-300 px-4 py-2 font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900 dark:focus-visible:ring-offset-zinc-950";

/**
 * "Continue with ..." buttons for the given providers, followed by an "or"
 * divider above the email form. Only providers that are configured on the
 * server are passed in (see `SocialSignIn`).
 */
export function SocialSignInButtons({
  providers,
}: {
  providers: readonly SocialProvider[];
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const translator = useTranslator();
  const { t } = translator;
  const [pending, setPending] = useState<SocialProvider | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A failed sign-in link also lands here with `?error=`; the magic link
  // form shows that one.
  const message =
    error ??
    (isMagicLinkError(searchParams)
      ? null
      : oauthErrorMessage(searchParams.get("error"), translator));

  async function signInWith(provider: SocialProvider) {
    if (pending) return;
    setPending(provider);
    setError(null);
    try {
      // Better Auth answers with the provider's authorize URL and the client
      // navigates there. Both URLs are same-origin paths: `callbackURL` is
      // sanitized against open redirects, and failures come back to this page.
      const { error } = await authClient.signIn.social({
        provider,
        callbackURL: callbackURLFromSearch(window.location.search),
        errorCallbackURL: pathname,
      });
      if (error) {
        setError(authErrorMessage(error, translator));
        setPending(null);
      }
      // On success the browser is leaving; stay pending so it can't resubmit.
    } catch {
      setError(authErrorMessage(null, translator));
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <FormError message={message} />
      <div className="flex flex-col gap-2" aria-busy={pending !== null}>
        {providers.map((provider) => (
          <LastUsedMarker key={provider} option={provider}>
            {(describedBy) => (
              <button
                type="button"
                disabled={pending !== null}
                aria-describedby={describedBy}
                onClick={() => signInWith(provider)}
                className={socialButtonClass}
              >
                {pending === provider
                  ? t("social.redirecting", {
                      provider: socialProviderLabels[provider],
                    })
                  : t("social.continueWith", {
                      provider: socialProviderLabels[provider],
                    })}
              </button>
            )}
          </LastUsedMarker>
        ))}
      </div>
      <div
        role="separator"
        className="flex items-center gap-3 text-sm text-zinc-600 dark:text-zinc-400"
      >
        <span className="h-px flex-1 bg-zinc-300 dark:bg-zinc-700" />
        {t("common.or")}
        <span className="h-px flex-1 bg-zinc-300 dark:bg-zinc-700" />
      </div>
    </div>
  );
}
