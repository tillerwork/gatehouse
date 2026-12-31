"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormError } from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import {
  cancelInvitationErrorMessage,
  type PendingInvitationRow,
} from "@/lib/pending-invitations";

const buttonClass =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900";

const dangerButtonClass =
  "rounded-md bg-red-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-800 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60";

/**
 * The active organization's pending invitations, for owners and admins:
 * the invited email, role, who sent it and when it expires (expired ones
 * are marked). Cancel asks for a second click, then calls Better Auth's
 * `authClient.organization.cancelInvitation`, which checks the permission
 * again, and re-renders the page without it. The flow is described in
 * `pending-invitations.ts`.
 */
export function PendingInvitationList({
  organizationName,
  rows,
}: {
  organizationName: string;
  rows: readonly PendingInvitationRow[];
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function cancel(invitationId: string) {
    if (pending) return;
    setPending(invitationId);
    setError(null);
    try {
      const { error: cancelError } =
        await authClient.organization.cancelInvitation({ invitationId });
      if (cancelError) {
        setError(cancelInvitationErrorMessage(cancelError));
        setPending(null);
        return;
      }
      setConfirming(null);
      router.refresh();
    } catch {
      setError(cancelInvitationErrorMessage(null));
    }
    setPending(null);
  }

  return (
    <section
      aria-labelledby="pending-invitations-heading"
      className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
    >
      <h2 id="pending-invitations-heading" className="text-lg font-semibold">
        Pending invitations to {organizationName}
      </h2>
      <FormError message={error} focusOnShow />
      {rows.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No pending invitations.
        </p>
      ) : (
        <ul
          className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800"
          aria-busy={pending !== null}
        >
          {rows.map((row) => (
            <li
              key={row.id}
              data-invitation={row.id}
              className="flex flex-col gap-3 py-3 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">
                    {row.email}
                    {row.expired ? (
                      <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900 dark:text-amber-100">
                        Expired
                      </span>
                    ) : null}
                  </span>
                  <span className="text-zinc-600 dark:text-zinc-400">
                    {row.role} · Invited by {row.invitedBy}
                  </span>
                  <span className="text-zinc-600 dark:text-zinc-400">
                    <time dateTime={row.expiresAt}>{row.expires}</time>
                  </span>
                </div>
                {confirming === row.id ? null : (
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={pending !== null}
                    aria-label={`Cancel the invitation for ${row.email}`}
                    onClick={() => {
                      setConfirming(row.id);
                      setError(null);
                    }}
                  >
                    Cancel
                  </button>
                )}
              </div>
              {confirming === row.id ? (
                <div
                  role="group"
                  aria-label={`Confirm cancelling the invitation for ${row.email}`}
                  className="flex flex-wrap items-center gap-2 rounded-md bg-zinc-50 p-3 dark:bg-zinc-900"
                >
                  <p className="grow">
                    Cancel the invitation for {row.email}? The link in their
                    email will stop working.
                  </p>
                  <button
                    type="button"
                    className={dangerButtonClass}
                    disabled={pending !== null}
                    aria-busy={pending === row.id || undefined}
                    onClick={() => void cancel(row.id)}
                  >
                    {pending === row.id ? "Cancelling…" : "Yes, cancel it"}
                  </button>
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={pending !== null}
                    onClick={() => setConfirming(null)}
                  >
                    Keep it
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
