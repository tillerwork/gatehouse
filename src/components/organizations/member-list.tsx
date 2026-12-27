"use client";

import { useState } from "react";
import {
  removeMember,
  transferOwnership,
  updateMemberRole,
} from "@/app/settings/organizations/actions";
import { FormError } from "@/components/auth/form-field";
import { authErrorMessage } from "@/lib/auth-validation";
import { roleLabel } from "@/lib/invitations";
import {
  ASSIGNABLE_ROLES,
  type AssignableRole,
  type MemberActions,
} from "@/lib/permissions";

const buttonClass =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900";

const dangerButtonClass =
  "rounded-md bg-red-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-800 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60";

/** One member as the list shows it, with what the viewer may do to them. */
export type MemberListRow = {
  id: string;
  name: string;
  email: string;
  role: string;
  isYou: boolean;
  actions: MemberActions;
};

type Confirming = { id: string; kind: "remove" | "transfer" } | null;

function assignableRole(role: string): AssignableRole {
  return (ASSIGNABLE_ROLES as readonly string[]).includes(role)
    ? (role as AssignableRole)
    : "member";
}

/**
 * The members of the active organization with their roles. Owners and
 * admins also get a role select and a Remove button on the members they may
 * manage, and owners a "Make owner" button that hands ownership over; which
 * ones show comes from `memberActions()` in `permissions.ts`. Each button
 * calls a server action that checks the permission again, as does Better
 * Auth; the page re-renders with the new list when it succeeds. Removing
 * and transferring ask for a second click first.
 */
export function MemberList({
  organizationName,
  rows,
}: {
  organizationName: string;
  rows: readonly MemberListRow[];
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [roles, setRoles] = useState<Record<string, AssignableRole>>({});

  async function run(
    key: string,
    action: () => ReturnType<typeof removeMember>,
    success: string,
  ) {
    if (pending) return;
    setPending(key);
    setError(null);
    setStatus("");
    try {
      const result = await action();
      if (result.ok) {
        setStatus(success);
        setConfirming(null);
      } else {
        setError(result.error);
      }
    } catch {
      setError(authErrorMessage(null));
    } finally {
      setPending(null);
    }
  }

  return (
    <section
      aria-labelledby="members-heading"
      className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
    >
      <h2 id="members-heading" className="text-lg font-semibold">
        Members of {organizationName}
      </h2>
      <FormError message={error} />
      <ul
        className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800"
        aria-busy={pending !== null}
      >
        {rows.map((row) => {
          const selected = roles[row.id] ?? assignableRole(row.role);
          const isConfirming = confirming?.id === row.id;
          return (
            <li
              key={row.id}
              data-member={row.id}
              className="flex flex-col gap-3 py-3 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">
                    {row.name}
                    {row.isYou ? (
                      <span className="ml-2 rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                        You
                      </span>
                    ) : null}
                  </span>
                  <span className="text-zinc-600 dark:text-zinc-400">
                    {row.email} · {roleLabel(row.role)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {row.actions.changeRole ? (
                    <>
                      <label htmlFor={`role-${row.id}`} className="sr-only">
                        Role for {row.name}
                      </label>
                      <select
                        id={`role-${row.id}`}
                        value={selected}
                        disabled={pending !== null}
                        onChange={(event) =>
                          setRoles((current) => ({
                            ...current,
                            [row.id]: event.target.value as AssignableRole,
                          }))
                        }
                        className="rounded-md border border-zinc-300 bg-transparent px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700"
                      >
                        {ASSIGNABLE_ROLES.map((value) => (
                          <option key={value} value={value}>
                            {roleLabel(value)}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className={buttonClass}
                        disabled={pending !== null || selected === row.role}
                        aria-label={`Save role for ${row.name}`}
                        onClick={() =>
                          run(
                            `role-${row.id}`,
                            () => updateMemberRole(row.id, selected),
                            `${row.name} is now ${selected === "admin" ? "an admin" : "a member"}.`,
                          )
                        }
                      >
                        Save role
                      </button>
                    </>
                  ) : null}
                  {row.actions.transferOwnership ? (
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={pending !== null}
                      aria-label={`Make ${row.name} the owner`}
                      onClick={() =>
                        setConfirming({ id: row.id, kind: "transfer" })
                      }
                    >
                      Make owner
                    </button>
                  ) : null}
                  {row.actions.remove ? (
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={pending !== null}
                      aria-label={`Remove ${row.name}`}
                      onClick={() =>
                        setConfirming({ id: row.id, kind: "remove" })
                      }
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
              </div>
              {isConfirming ? (
                <div
                  role="group"
                  aria-label="Confirm"
                  className="flex flex-wrap items-center gap-2 rounded-md bg-zinc-50 p-3 dark:bg-zinc-900"
                >
                  <p className="grow">
                    {confirming.kind === "remove"
                      ? `Remove ${row.name} from ${organizationName}?`
                      : `Make ${row.name} the owner of ${organizationName}? You will become an admin.`}
                  </p>
                  <button
                    type="button"
                    className={dangerButtonClass}
                    disabled={pending !== null}
                    onClick={() =>
                      confirming.kind === "remove"
                        ? run(
                            `remove-${row.id}`,
                            () => removeMember(row.id),
                            `${row.name} was removed.`,
                          )
                        : run(
                            `transfer-${row.id}`,
                            () => transferOwnership(row.id),
                            `${row.name} is now the owner.`,
                          )
                    }
                  >
                    {confirming.kind === "remove"
                      ? "Yes, remove"
                      : "Yes, transfer ownership"}
                  </button>
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={pending !== null}
                    onClick={() => setConfirming(null)}
                  >
                    Cancel
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
        {status}
      </p>
    </section>
  );
}
