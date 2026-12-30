"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormError } from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import {
  ONLY_OWNER_MESSAGE,
  leaveOrganizationErrorMessage,
} from "@/lib/leave-organization";

const buttonClass =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900";

const dangerButtonClass =
  "rounded-md bg-red-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-800 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60";

type LeaveOrganizationProps = {
  organizationId: string;
  organizationName: string;
  /**
   * False for the organization's only owner (see `canLeaveOrganization`):
   * the button is disabled and says why. Better Auth refuses it anyway.
   */
  canLeave: boolean;
};

/**
 * "Leave organization" for the active organization, with a second click to
 * confirm. It calls Better Auth's `authClient.organization.leave`, which
 * also clears the session's active organization, then re-renders the page.
 * The flow and the last-owner rule are in `leave-organization.ts`.
 */
export function LeaveOrganization({
  organizationId,
  organizationName,
  canLeave,
}: LeaveOrganizationProps) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function leave() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const { error: leaveError } = await authClient.organization.leave({
        organizationId,
      });
      if (leaveError) {
        setError(leaveOrganizationErrorMessage(leaveError));
        setPending(false);
        return;
      }
      // The organization is gone from this page once it re-renders; stay
      // pending until then so the button cannot be pressed again.
      router.refresh();
    } catch {
      setError(leaveOrganizationErrorMessage(null));
      setPending(false);
    }
  }

  return (
    <section
      aria-labelledby="leave-organization-heading"
      className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
    >
      <h2 id="leave-organization-heading" className="text-lg font-semibold">
        Leave {organizationName}
      </h2>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        You will lose access to its members and settings. To come back, someone
        in it has to invite you again.
      </p>
      <FormError message={error} focusOnShow />
      {!canLeave ? (
        <p
          id="leave-organization-blocked"
          className="text-sm text-zinc-700 dark:text-zinc-300"
        >
          {ONLY_OWNER_MESSAGE}
        </p>
      ) : null}
      {confirming ? (
        <div
          role="group"
          aria-label={`Confirm leaving ${organizationName}`}
          className="flex flex-wrap items-center gap-3"
        >
          <p className="text-sm font-medium">
            Leave {organizationName}? This cannot be undone.
          </p>
          <button
            type="button"
            className={dangerButtonClass}
            disabled={pending}
            aria-busy={pending || undefined}
            onClick={() => void leave()}
          >
            {pending ? "Leaving…" : "Yes, leave"}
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
            disabled={!canLeave}
            aria-describedby={
              canLeave ? undefined : "leave-organization-blocked"
            }
            onClick={() => setConfirming(true)}
          >
            Leave organization
          </button>
        </div>
      )}
    </section>
  );
}
