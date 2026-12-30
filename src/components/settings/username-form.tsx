"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import {
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  normalizeUsername,
  usernameErrorMessage,
  validateUsername,
} from "@/lib/username";

type UsernameFormProps = {
  /** The saved username, or `null` when the user has none yet. */
  username: string | null;
};

/**
 * Sets or changes the signed-in user's username, which they can then use
 * instead of their email to sign in. The value is checked with
 * `validateUsername` from `username.ts`, then saved lower case with Better
 * Auth's `updateUser`; the server checks the rules again and refuses a name
 * someone else has (`username-plugin.ts`).
 */
export function UsernameForm({ username }: UsernameFormProps) {
  const router = useRouter();
  const [value, setValue] = useState(username ?? "");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const problem = validateUsername(value);
    setFieldError(problem);
    setError(null);
    setSaved(false);
    if (problem) {
      const input = form.elements.namedItem("username");
      if (input instanceof HTMLElement) input.focus();
      return;
    }
    const next = normalizeUsername(value);
    setPending(true);
    try {
      const { error: updateError } = await authClient.updateUser({
        username: next,
      });
      if (updateError) {
        setError(usernameErrorMessage(updateError));
        return;
      }
      setValue(next);
      setSaved(true);
      router.refresh();
    } catch {
      setError(usernameErrorMessage(null));
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      aria-labelledby="username-heading"
      className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
    >
      <div className="flex flex-col gap-1">
        <h2 id="username-heading" className="text-lg font-semibold">
          Username
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {username
            ? "You can sign in with your username instead of your email."
            : "Pick a username to sign in with instead of your email."}
        </p>
      </div>
      <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
        <FormError message={error} focusOnShow />
        <FormField
          id="profile-username"
          name="username"
          label="Username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={USERNAME_MAX_LENGTH * 2}
          hint={`${USERNAME_MIN_LENGTH} to ${USERNAME_MAX_LENGTH} letters, numbers, dots or underscores. Saved in lower case.`}
          error={fieldError}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setSaved(false);
          }}
          disabled={pending}
        />
        <div className="flex items-center gap-3">
          <SubmitButton pending={pending} pendingLabel="Saving…">
            Save username
          </SubmitButton>
          <p
            role="status"
            aria-live="polite"
            className="text-sm text-green-800 dark:text-green-300"
          >
            {saved ? "Username saved." : ""}
          </p>
        </div>
      </form>
    </section>
  );
}
