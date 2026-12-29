"use client";

import { useState, type FormEvent } from "react";
import {
  FormError,
  FormField,
  submitButtonClass,
} from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import {
  CHANGE_EMAIL_CALLBACK_URL,
  changeEmailErrorMessage,
  validateNewEmail,
} from "@/lib/change-email";

const secondaryButtonClass =
  "rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium hover:bg-zinc-50 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:ring-offset-2 focus-visible:outline-none dark:border-zinc-700 dark:hover:bg-zinc-900 dark:focus-visible:ring-offset-zinc-950";

const NEW_EMAIL_FIELD_ID = "change-email-new";

function focusNewEmailField() {
  document.getElementById(NEW_EMAIL_FIELD_ID)?.focus();
}

type ChangeEmailFormProps = {
  /** The account's current email address. */
  currentEmail: string;
};

/**
 * Asks Better Auth to move the account to a new email address. Better Auth
 * emails a link to the new address and changes nothing until it is opened,
 * so after sending the form shows that the change is pending and that the
 * current address stays in use. The answer is the same whether or not
 * another account uses the address (see `change-email.ts`), so the pending
 * message never says more than "check that inbox".
 */
export function ChangeEmailForm({ currentEmail }: ChangeEmailFormProps) {
  const [newEmail, setNewEmail] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const invalid = validateNewEmail(newEmail, currentEmail);
    setFieldError(invalid);
    setError(null);
    if (invalid) {
      focusNewEmailField();
      return;
    }
    const target = newEmail.trim().toLowerCase();
    setPending(true);
    try {
      const { error: changeError } = await authClient.changeEmail({
        newEmail: target,
        callbackURL: CHANGE_EMAIL_CALLBACK_URL,
      });
      if (changeError) {
        setError(changeEmailErrorMessage(changeError));
        return;
      }
      setSentTo(target);
      setNewEmail("");
    } catch {
      setError(changeEmailErrorMessage(null));
    } finally {
      setPending(false);
    }
  }

  function startOver() {
    setSentTo(null);
    // Wait for the form to render again before moving focus to it.
    requestAnimationFrame(focusNewEmailField);
  }

  return (
    <section
      aria-labelledby="change-email-heading"
      className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
    >
      <div className="flex flex-col gap-1">
        <h2 id="change-email-heading" className="text-lg font-semibold">
          Email address
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          You sign in and get account emails at{" "}
          <span className="font-medium text-zinc-900 dark:text-zinc-100">
            {currentEmail}
          </span>
          .
        </p>
      </div>
      <div role="status" aria-live="polite">
        {sentTo ? (
          <div className="flex flex-col gap-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
            <p>
              <strong className="font-semibold">Change pending.</strong> Open
              the link we sent to {sentTo} to confirm it. Until then your email
              stays {currentEmail}. The link works for 1 hour.
            </p>
          </div>
        ) : null}
      </div>
      {sentTo ? (
        <div>
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={startOver}
          >
            Use a different address
          </button>
        </div>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
          <FormError message={error} />
          <FormField
            id={NEW_EMAIL_FIELD_ID}
            name="newEmail"
            label="New email address"
            type="email"
            autoComplete="email"
            spellCheck={false}
            hint="We will send a link to the new address. Nothing changes until you open it."
            error={fieldError}
            value={newEmail}
            onChange={(event) => setNewEmail(event.target.value)}
            disabled={pending}
          />
          <div>
            <button
              type="submit"
              className={submitButtonClass}
              disabled={pending}
            >
              {pending ? "Sending link…" : "Change email"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
