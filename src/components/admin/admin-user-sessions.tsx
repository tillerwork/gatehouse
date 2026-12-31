"use client";

import { useState } from "react";
import { revokeUserSessions } from "@/app/admin/actions";
import { FormError } from "@/components/auth/form-field";
import {
  type AdminSessionRow,
  adminSessionsSummary,
} from "@/lib/admin-sessions";
import { authErrorMessage } from "@/lib/auth-validation";

const buttonClass =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900";

const dangerButtonClass =
  "rounded-md bg-red-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-800 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60";

type AdminUserSessionsProps = {
  userId: string;
  /** The user's name, or their email when they have none. */
  label: string;
  rows: readonly AdminSessionRow[];
  /** False on an admin's own page: they use `/settings/sessions`. */
  canRevoke: boolean;
};

/**
 * A user's sessions on the admin user page (device, signed in, last
 * active, expiry; never a token) and "Sign out everywhere", which asks for
 * a second click and calls the `revokeUserSessions` server action. The
 * action checks the admin role again, as does Better Auth, and re-renders
 * the page, so the list empties once it succeeds.
 */
export function AdminUserSessions({
  userId,
  label,
  rows,
  canRevoke,
}: AdminUserSessionsProps) {
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  async function revokeAll() {
    if (pending) return;
    setPending(true);
    setError(null);
    setStatus("");
    try {
      const result = await revokeUserSessions(userId);
      if (result.ok) {
        setStatus(`${label} was signed out everywhere.`);
        setConfirming(false);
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
      aria-labelledby="admin-user-sessions-heading"
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1">
        <h2 id="admin-user-sessions-heading" className="text-lg font-semibold">
          Sessions
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {adminSessionsSummary(rows.length)}
        </p>
      </div>
      {rows.length > 0 ? (
        <ul className="flex flex-col divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {rows.map((row) => (
            <li
              key={row.id}
              data-session={row.id}
              className="flex flex-col gap-0.5 p-4 text-sm"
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
      <FormError message={error} focusOnShow />
      {!canRevoke ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          These are your own sessions. Sign out your other devices from your
          session settings.
        </p>
      ) : confirming ? (
        <div
          role="group"
          aria-label={`Confirm signing ${label} out everywhere`}
          className="flex flex-wrap items-center gap-3"
        >
          <p className="text-sm font-medium">
            Sign {label} out of every device? They can sign in again.
          </p>
          <button
            type="button"
            className={dangerButtonClass}
            disabled={pending}
            aria-busy={pending || undefined}
            onClick={() => void revokeAll()}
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
            disabled={rows.length === 0}
            onClick={() => {
              setConfirming(true);
              setStatus("");
            }}
          >
            Sign out everywhere
          </button>
        </div>
      )}
      <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
        {status}
      </p>
    </section>
  );
}
