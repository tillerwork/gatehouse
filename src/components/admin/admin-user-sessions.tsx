"use client";

import { useState } from "react";
import { revokeUserSessions } from "@/app/admin/actions";
import { FormError } from "@/components/auth/form-field";
import { type AdminSessionRow, adminSessionsSummary } from "@/lib/admin";
import { authErrorMessage } from "@/lib/auth-validation";

const buttonClass =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900";

const dangerButtonClass =
  "rounded-md bg-red-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-800 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60";

/**
 * A user's active sessions on their admin page (device, when they signed
 * in, when the session was last active and when it expires; never a
 * token), and "Sign out everywhere", which asks for a second click and
 * calls the `revokeUserSessions` server action. The action checks the
 * admin role again, as does Better Auth; the page re-renders with the
 * empty list when it succeeds. Hidden for the admin's own account
 * (`isYou`), which has `/settings/sessions` for that.
 */
export function AdminUserSessions({
  userId,
  userLabel,
  rows,
  isYou,
}: {
  userId: string;
  /** The user's name, or their email when they have none. */
  userLabel: string;
  rows: readonly AdminSessionRow[];
  isYou: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  async function signOutEverywhere() {
    if (pending) return;
    setPending(true);
    setError(null);
    setStatus("");
    try {
      const result = await revokeUserSessions(userId);
      if (result.ok) {
        setConfirming(false);
        setStatus(`${userLabel} is signed out everywhere.`);
      } else {
        setError(result.error);
      }
    } catch {
      setError(authErrorMessage(null));
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      aria-labelledby="user-sessions-heading"
      className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
    >
      <div className="flex flex-col gap-1">
        <h2 id="user-sessions-heading" className="text-lg font-semibold">
          Sessions
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {adminSessionsSummary(rows.length)}
        </p>
      </div>
      <FormError message={error} focusOnShow />
      <p role="status" className="text-sm text-zinc-700 dark:text-zinc-300">
        {status}
      </p>
      {rows.length > 0 ? (
        <ul className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800">
          {rows.map((row) => (
            <li
              key={row.id}
              data-session={row.id}
              className="flex flex-col gap-0.5 py-3 text-sm"
            >
              <span className="font-medium">{row.device}</span>
              <span className="text-zinc-600 dark:text-zinc-400">
                Signed in{" "}
                <time dateTime={row.createdAt}>{row.createdLabel}</time> · Last
                active{" "}
                <time dateTime={row.lastActiveAt}>{row.lastActiveLabel}</time> ·
                Expires <time dateTime={row.expiresAt}>{row.expiresLabel}</time>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {isYou ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          This is your account. Manage your own sessions in your settings.
        </p>
      ) : rows.length === 0 ? null : confirming ? (
        <div
          role="group"
          aria-label={`Confirm signing ${userLabel} out everywhere`}
          className="flex flex-wrap items-center gap-2 rounded-md bg-zinc-50 p-3 text-sm dark:bg-zinc-900"
        >
          <p className="grow">
            Sign {userLabel} out of every device? They are not banned and can
            sign in again.
          </p>
          <button
            type="button"
            className={dangerButtonClass}
            disabled={pending}
            aria-busy={pending || undefined}
            onClick={() => void signOutEverywhere()}
          >
            {pending ? "Signing out…" : "Yes, sign out everywhere"}
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={pending}
            onClick={() => {
              setConfirming(false);
              setError(null);
            }}
          >
            Cancel
          </button>
        </div>
      ) : (
        <div>
          <button
            type="button"
            className={buttonClass}
            onClick={() => {
              setConfirming(true);
              setStatus("");
            }}
          >
            Sign out everywhere
          </button>
        </div>
      )}
    </section>
  );
}
