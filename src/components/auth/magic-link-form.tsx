"use client";

import { useState, type FormEvent } from "react";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/auth/form-field";
import { LastUsedMarker } from "@/components/auth/last-used-marker";
import { authClient } from "@/lib/auth-client";
import {
  authErrorMessage,
  callbackURLFromSearch,
  validateEmail,
} from "@/lib/auth-validation";
import {
  MAGIC_LINK_ERROR_PATH,
  MAGIC_LINK_TOKEN_TTL_SECONDS,
} from "@/lib/magic-link";

const VALID_MINUTES = Math.round(MAGIC_LINK_TOKEN_TTL_SECONDS / 60);

const secondaryButtonClass =
  "rounded-md border border-zinc-300 px-4 py-2 font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900 dark:focus-visible:ring-offset-zinc-950";

/**
 * "Email me a sign-in link": asks Better Auth to email a one-time sign-in
 * link (see `magic-link.ts`). The confirmation is the same whether or not
 * the address has an account (the server answers the same way too), so the
 * form cannot be used to find out who has signed up. After the link is
 * opened, the user lands on the same page the password form would send
 * them to.
 */
export function MagicLinkForm() {
  const [emailError, setEmailError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const email = String(new FormData(form).get("email") ?? "").trim();

    const error = validateEmail(email);
    setEmailError(error);
    setFormError(null);
    setSentTo(null);
    if (error) {
      const field = form.elements.namedItem("email");
      if (field instanceof HTMLElement) field.focus();
      return;
    }

    setPending(true);
    try {
      // The server pins both redirects in the emailed link anyway.
      const result = await authClient.signIn.magicLink({
        email,
        callbackURL: callbackURLFromSearch(window.location.search),
        errorCallbackURL: MAGIC_LINK_ERROR_PATH,
      });
      if (result.error) {
        setFormError(authErrorMessage(result.error));
      } else {
        setSentTo(email);
      }
    } catch {
      setFormError(authErrorMessage(null));
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      aria-busy={pending}
      aria-labelledby="magic-link-heading"
      className="flex flex-col gap-4"
    >
      <h2 id="magic-link-heading" className="text-base font-medium">
        Sign in without a password
      </h2>
      <FormError message={formError} focusOnShow />
      <FormField
        id="magic-link-email"
        name="email"
        label="Email"
        type="email"
        autoComplete="email"
        inputMode="email"
        hint="We'll email you a link that signs you in."
        required
        error={emailError}
      />
      <LastUsedMarker option="magic-link">
        {(describedBy) => (
          <SubmitButton
            pending={pending}
            pendingLabel="Sending…"
            className={secondaryButtonClass}
            describedBy={describedBy}
          >
            Email me a sign-in link
          </SubmitButton>
        )}
      </LastUsedMarker>
      <div role="status" aria-live="polite">
        {sentTo ? (
          <div className="flex flex-col gap-1 text-sm text-zinc-600 dark:text-zinc-400">
            <p className="font-medium text-zinc-900 dark:text-zinc-100">
              Check your inbox
            </p>
            <p>
              If {sentTo} has an account, a sign-in link is on its way. It works
              once, for {VALID_MINUTES} minutes. Accounts with two-factor
              authentication sign in with their password instead.
            </p>
          </div>
        ) : null}
      </div>
    </form>
  );
}
