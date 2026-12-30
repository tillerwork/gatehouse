"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FormError, FormField } from "@/components/auth/form-field";
import { usePasskeySupport } from "@/components/auth/use-passkey-support";
import { authClient } from "@/lib/auth-client";
import {
  isPasskeyCancelled,
  normalizePasskeyName,
  PASSKEY_NAME_MAX_LENGTH,
  passkeyErrorMessage,
  validatePasskeyName,
} from "@/lib/passkey";

const buttonClass =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900";

/** One passkey as the list shows it; the page builds these on the server. */
export type PasskeyRow = {
  id: string;
  label: string;
  /** ISO date for `<time dateTime>`, or `null` when unknown. */
  addedAt: string | null;
  /** "Dec 30, 2026, 2:00 PM UTC", or `null` when unknown. */
  addedLabel: string | null;
  synced: boolean;
};

/**
 * The passkeys section of `/settings/security`: the user's passkeys with a
 * Delete button each, and a form that adds one with a name. Adding runs the
 * browser's WebAuthn dialog through `authClient.passkey.addPasskey`;
 * deleting calls `authClient.passkey.deletePasskey`. Better Auth checks the
 * session again for both and only touches the user's own passkeys. After a
 * change the page re-renders on the server with the new list.
 *
 * Whether the browser can make passkeys is only known after the first
 * render, so the form appears then (or a note when it cannot).
 */
export function PasskeySettings({ rows }: { rows: readonly PasskeyRow[] }) {
  const router = useRouter();
  const supported = usePasskeySupport();
  const [nameError, setNameError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const raw = String(new FormData(form).get("name") ?? "");
    const problem = validatePasskeyName(raw);
    setNameError(problem);
    setError(null);
    setStatus(null);
    if (problem) {
      const field = form.elements.namedItem("name");
      if (field instanceof HTMLElement) field.focus();
      return;
    }
    const name = normalizePasskeyName(raw) ?? raw;

    setPending("add");
    try {
      const result = await authClient.passkey.addPasskey({ name });
      if (result?.error) {
        if (isPasskeyCancelled(result.error)) {
          setStatus("No passkey was added.");
        } else {
          setError(passkeyErrorMessage(result.error));
        }
        return;
      }
      form.reset();
      setStatus(`Added the passkey “${name}”.`);
      router.refresh();
    } catch {
      setError(passkeyErrorMessage(null));
    } finally {
      setPending(null);
    }
  }

  async function handleDelete(row: PasskeyRow) {
    if (pending) return;
    setPending(row.id);
    setError(null);
    setStatus(null);
    try {
      const result = await authClient.passkey.deletePasskey({ id: row.id });
      if (result.error) {
        setError(passkeyErrorMessage(result.error));
        return;
      }
      setStatus(`Deleted the passkey “${row.label}”.`);
      router.refresh();
    } catch {
      setError(passkeyErrorMessage(null));
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <FormError message={error} />
      {rows.length > 0 ? (
        <ul
          aria-label="Your passkeys"
          aria-busy={pending !== null}
          className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800"
        >
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex flex-wrap items-center justify-between gap-4 py-3 text-sm"
            >
              <div className="flex flex-col gap-0.5">
                <span className="font-medium">
                  {row.label}
                  {row.synced ? (
                    <span className="ml-2 rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                      Synced
                    </span>
                  ) : null}
                </span>
                {row.addedAt && row.addedLabel ? (
                  <span className="text-zinc-600 dark:text-zinc-400">
                    Added <time dateTime={row.addedAt}>{row.addedLabel}</time>
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                className={buttonClass}
                disabled={pending !== null}
                aria-label={`Delete the passkey ${row.label}`}
                onClick={() => handleDelete(row)}
              >
                {pending === row.id ? "Deleting…" : "Delete"}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          You have no passkeys yet.
        </p>
      )}
      {supported === false ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          This browser cannot create passkeys. Use a recent version of Chrome,
          Edge, Firefox or Safari to add one.
        </p>
      ) : null}
      {supported ? (
        <form
          noValidate
          onSubmit={handleAdd}
          aria-busy={pending === "add"}
          aria-labelledby="add-passkey-heading"
          className="flex flex-col gap-4"
        >
          <h3 id="add-passkey-heading" className="text-base font-medium">
            Add a passkey
          </h3>
          <FormField
            id="passkey-name"
            name="name"
            label="Name"
            autoComplete="off"
            maxLength={PASSKEY_NAME_MAX_LENGTH}
            hint="So you can tell your passkeys apart, for example “Work laptop”."
            required
            error={nameError}
          />
          <div>
            <button
              type="submit"
              className={buttonClass}
              disabled={pending !== null}
            >
              {pending === "add" ? "Waiting for your device…" : "Add passkey"}
            </button>
          </div>
        </form>
      ) : null}
      <div role="status" aria-live="polite" className="text-sm">
        {status}
      </div>
    </div>
  );
}
