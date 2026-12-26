"use client";

import { useState } from "react";
import {
  revokeOtherSessions,
  revokeSession,
} from "@/app/settings/sessions/actions";
import { FormError } from "@/components/auth/form-field";
import { authErrorMessage } from "@/lib/auth-validation";
import type { SessionRow } from "@/lib/session-list";

const buttonClass =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900";

/** `pending` value while "Sign out other sessions" runs. */
const OTHERS = "others";

/**
 * The user's sessions, this device first, with a Revoke button for every
 * other session and one to end them all. Both call server actions that
 * re-check the session and only ever touch the user's own sessions; the
 * page re-renders with the new list when they succeed.
 */
export function SessionsManager({ rows }: { rows: readonly SessionRow[] }) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasOthers = rows.some((row) => !row.current);

  async function run(
    key: string,
    action: () => ReturnType<typeof revokeOtherSessions>,
  ) {
    if (pending) return;
    setPending(key);
    setError(null);
    try {
      const result = await action();
      if (!result.ok) setError(result.error);
    } catch {
      setError(authErrorMessage(null));
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <FormError message={error} />
      <ul
        className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800"
        aria-busy={pending !== null}
      >
        {rows.map((row) => (
          <li
            key={row.id}
            data-session={row.current ? "current" : "other"}
            className="flex flex-wrap items-center justify-between gap-4 py-3 text-sm"
          >
            <div className="flex flex-col gap-0.5">
              <span className="font-medium">
                {row.device}
                {row.current ? (
                  <span className="ml-2 rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                    This device
                  </span>
                ) : null}
              </span>
              <span className="text-zinc-600 dark:text-zinc-400">
                Signed in{" "}
                <time dateTime={row.createdAt}>{row.createdLabel}</time>
              </span>
            </div>
            {row.current ? null : (
              <button
                type="button"
                className={buttonClass}
                disabled={pending !== null}
                aria-label={`Revoke ${row.device}, signed in ${row.createdLabel}`}
                onClick={() => run(row.id, () => revokeSession(row.id))}
              >
                {pending === row.id ? "Revoking…" : "Revoke"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {hasOthers ? (
        <div>
          <button
            type="button"
            className={buttonClass}
            disabled={pending !== null}
            onClick={() => run(OTHERS, () => revokeOtherSessions())}
          >
            {pending === OTHERS
              ? "Signing out other sessions…"
              : "Sign out all other sessions"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
