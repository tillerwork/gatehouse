"use client";

import Link from "next/link";
import { useState } from "react";
import { banUser, unbanUser } from "@/app/admin/actions";
import { FormError } from "@/components/auth/form-field";
import {
  adminUserPath,
  BAN_DURATIONS,
  type BanDuration,
  banLabel,
  type BanState,
  formatAdminDate,
  isAppAdmin,
  MAX_BAN_REASON_LENGTH,
} from "@/lib/admin";
import { authErrorMessage } from "@/lib/auth-validation";

const buttonClass =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900";

const dangerButtonClass =
  "rounded-md bg-red-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-800 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60";

const inputClass =
  "rounded-md border border-zinc-300 bg-transparent px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700";

const badgeClass =
  "ml-2 rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300";

/** One user as the admin list shows them. */
export type AdminUserRow = {
  id: string;
  name: string;
  email: string;
  role: string | null;
  /** ISO date-time. */
  createdAt: string;
  isYou: boolean;
  ban: BanState;
};

/**
 * The admin list of users with their status. Each name links to the
 * user's page (`/admin/users/<id>`) with their sessions. Each user other than the
 * admin themselves has a Ban button, which opens a short form for the
 * reason and how long the ban lasts; banned users have an Unban button.
 * Both call server actions that check the admin role again, as does Better
 * Auth; the page re-renders with the new state when they succeed.
 */
export function AdminUserList({ rows }: { rows: readonly AdminUserRow[] }) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [banning, setBanning] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [duration, setDuration] = useState<BanDuration>("7d");

  async function run(
    key: string,
    action: () => ReturnType<typeof unbanUser>,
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
        setBanning(null);
        setReason("");
      } else {
        setError(result.error);
      }
    } catch {
      setError(authErrorMessage(null));
    } finally {
      setPending(null);
    }
  }

  function openBanForm(id: string) {
    setBanning(id);
    setReason("");
    setDuration("7d");
    setError(null);
  }

  if (rows.length === 0) {
    return (
      <p className="rounded-lg border border-zinc-200 p-4 text-sm text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
        No users found.
      </p>
    );
  }

  return (
    <section aria-label="Users" className="flex flex-col gap-4">
      <FormError message={error} />
      <ul
        className="flex flex-col divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800"
        aria-busy={pending !== null}
      >
        {rows.map((row) => {
          const label = row.name.trim() || row.email;
          const isBanning = banning === row.id;
          return (
            <li
              key={row.id}
              data-user={row.id}
              className="flex flex-col gap-3 p-4 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">
                    <Link
                      href={adminUserPath(row.id)}
                      className="rounded-sm underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none"
                    >
                      {label}
                    </Link>
                    {isAppAdmin(row.role) ? (
                      <span className={badgeClass}>Admin</span>
                    ) : null}
                    {row.isYou ? <span className={badgeClass}>You</span> : null}
                  </span>
                  <span className="text-zinc-600 dark:text-zinc-400">
                    {row.email} · Joined {formatAdminDate(row.createdAt)}
                  </span>
                  <span
                    data-ban-status={row.ban.status}
                    className={
                      row.ban.status === "banned"
                        ? "text-red-700 dark:text-red-400"
                        : "text-zinc-600 dark:text-zinc-400"
                    }
                  >
                    {banLabel(row.ban)}
                    {row.ban.status === "banned" && row.ban.reason
                      ? ` · Reason: ${row.ban.reason}`
                      : ""}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {row.ban.status === "banned" ? (
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={pending !== null}
                      aria-label={`Unban ${label}`}
                      onClick={() =>
                        run(
                          `unban-${row.id}`,
                          () => unbanUser(row.id),
                          `${label} can sign in again.`,
                        )
                      }
                    >
                      Unban
                    </button>
                  ) : row.isYou ? null : (
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={pending !== null}
                      aria-label={`Ban ${label}`}
                      aria-expanded={isBanning}
                      onClick={() => openBanForm(row.id)}
                    >
                      Ban
                    </button>
                  )}
                </div>
              </div>
              {isBanning ? (
                <form
                  aria-label={`Ban ${label}`}
                  className="flex flex-col gap-3 rounded-md bg-zinc-50 p-3 dark:bg-zinc-900"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void run(
                      `ban-${row.id}`,
                      () => banUser(row.id, reason, duration),
                      `${label} was banned and signed out.`,
                    );
                  }}
                >
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={`ban-reason-${row.id}`}
                      className="font-medium"
                    >
                      Reason
                    </label>
                    <input
                      id={`ban-reason-${row.id}`}
                      value={reason}
                      required
                      maxLength={MAX_BAN_REASON_LENGTH}
                      onChange={(event) => setReason(event.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={`ban-duration-${row.id}`}
                      className="font-medium"
                    >
                      Ban lasts
                    </label>
                    <select
                      id={`ban-duration-${row.id}`}
                      value={duration}
                      onChange={(event) =>
                        setDuration(event.target.value as BanDuration)
                      }
                      className={inputClass}
                    >
                      {BAN_DURATIONS.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      className={dangerButtonClass}
                      disabled={pending !== null}
                    >
                      Ban user
                    </button>
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={pending !== null}
                      onClick={() => setBanning(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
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
