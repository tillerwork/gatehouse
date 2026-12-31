"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormError } from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import type { ApiKeyRow } from "@/lib/api-keys";
import { authErrorMessage } from "@/lib/auth-validation";

const buttonClass =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900";

/**
 * The user's API keys (name, first characters, created, last used and
 * expiry; never the key), newest first, each with a Delete button. Delete
 * asks for a second click, then calls `authClient.apiKey.delete`; Better
 * Auth only deletes the user's own keys. The page re-renders with the new
 * list.
 */
export function ApiKeyList({ rows }: { rows: readonly ApiKeyRow[] }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove(id: string) {
    if (pending) return;
    if (confirming !== id) {
      setConfirming(id);
      return;
    }
    setPending(id);
    setError(null);
    try {
      const result = await authClient.apiKey.delete({ keyId: id });
      if (result.error) {
        setError(authErrorMessage(result.error));
        return;
      }
      setConfirming(null);
      router.refresh();
    } catch {
      setError(authErrorMessage(null));
    } finally {
      setPending(null);
    }
  }

  if (rows.length === 0) {
    return (
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        No API keys yet.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <FormError message={error} />
      <ul
        aria-label="API keys"
        aria-busy={pending !== null}
        className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800"
      >
        {rows.map((row) => (
          <li
            key={row.id}
            className="flex flex-wrap items-center justify-between gap-4 py-3 text-sm"
          >
            <div className="flex flex-col gap-0.5">
              <span className="font-medium">{row.name}</span>
              <span className="font-mono text-zinc-600 dark:text-zinc-400">
                {row.start}
              </span>
              <span className="text-zinc-600 dark:text-zinc-400">
                Created {row.createdAt} · Last used {row.lastUsed} ·{" "}
                <span
                  className={
                    row.expired ? "text-red-700 dark:text-red-400" : undefined
                  }
                >
                  {row.expires}
                </span>
              </span>
            </div>
            <button
              type="button"
              className={buttonClass}
              disabled={pending !== null}
              aria-label={
                confirming === row.id
                  ? `Confirm deleting ${row.name}`
                  : `Delete ${row.name}`
              }
              onClick={() => remove(row.id)}
            >
              {pending === row.id
                ? "Deleting…"
                : confirming === row.id
                  ? "Confirm delete"
                  : "Delete"}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
