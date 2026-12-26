"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FormError, FormField } from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import {
  ACCOUNT_DELETED_PATH,
  deleteAccountErrorMessage,
  emailConfirmationMatches,
} from "@/lib/delete-account";

const deleteButtonClass =
  "rounded-md bg-red-700 px-4 py-2 font-medium text-white hover:bg-red-800 focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:bg-red-600 dark:hover:bg-red-500 dark:focus-visible:ring-offset-zinc-950";

type DeleteAccountFormProps = {
  /** The account's email address, which the user types to confirm. */
  email: string;
  /** Whether the account has a password; Better Auth then requires it. */
  hasPassword: boolean;
};

/**
 * The danger zone: deletes the signed-in user's account for good. The user
 * types their email to confirm and, when the account has one, their
 * password. Better Auth checks the password (or, for GitHub/Google-only
 * accounts, that the session is fresh) and deletes the user with their
 * sessions and linked accounts; see `delete-account.ts`.
 */
export function DeleteAccountForm({
  email,
  hasPassword,
}: DeleteAccountFormProps) {
  const router = useRouter();
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirmed = emailConfirmationMatches(confirmation, email);
  const ready = confirmed && (!hasPassword || password !== "");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || pending) return;
    setPending(true);
    setError(null);
    try {
      const { error: deleteError } = await authClient.deleteUser(
        hasPassword ? { password } : {},
      );
      if (deleteError) {
        setError(deleteAccountErrorMessage(deleteError));
        setPending(false);
        return;
      }
      router.replace(ACCOUNT_DELETED_PATH);
      router.refresh();
    } catch {
      setError(deleteAccountErrorMessage(null));
      setPending(false);
    }
  }

  return (
    <section
      aria-labelledby="danger-zone-heading"
      className="flex flex-col gap-4 rounded-lg border border-red-300 p-4 dark:border-red-900"
    >
      <div className="flex flex-col gap-1">
        <h2 id="danger-zone-heading" className="text-lg font-semibold">
          Danger zone
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Deleting your account removes your profile, your sign-in methods and
          every session, and signs you out on all devices. This cannot be
          undone.
        </p>
      </div>
      <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
        <FormError message={error} />
        <FormField
          id="delete-account-confirmation"
          name="confirmation"
          label={`Type ${email} to confirm`}
          type="email"
          autoComplete="off"
          spellCheck={false}
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          disabled={pending}
        />
        {hasPassword ? (
          <FormField
            id="delete-account-password"
            name="password"
            label="Password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={pending}
          />
        ) : (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            You sign in with GitHub or Google only, so no password is needed. If
            you signed in more than a day ago, you will be asked to sign in
            again first.
          </p>
        )}
        <div>
          <button
            type="submit"
            className={deleteButtonClass}
            disabled={!ready || pending}
          >
            {pending ? "Deleting account…" : "Delete my account"}
          </button>
        </div>
      </form>
    </section>
  );
}
