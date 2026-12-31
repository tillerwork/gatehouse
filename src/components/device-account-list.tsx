"use client";

import { UserAvatar } from "@/components/user-avatar";
import type { DeviceAccount } from "@/lib/device-accounts";
import { displayName } from "@/lib/user-display";

const switchClass =
  "flex min-w-0 flex-1 items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-zinc-100 focus-visible:bg-zinc-100 focus-visible:outline-none disabled:opacity-60 dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800";
const signOutClass =
  "shrink-0 rounded-md px-2 py-1 text-xs text-zinc-600 hover:bg-zinc-100 focus-visible:bg-zinc-100 focus-visible:outline-none disabled:opacity-60 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800";

type DeviceAccountListProps = {
  /** The other accounts this browser is signed in to (not the current one). */
  accounts: DeviceAccount[];
  /** The session id an action is running for, if any; disables the list. */
  pendingId: string | null;
  onSwitch: (sessionId: string) => void;
  onSignOut: (sessionId: string) => void;
};

/**
 * The other accounts in the user menu: each switches to that account, with
 * its own "Sign out" button. Rows are keyed by session id; nothing here
 * ever sees a session token (see `device-accounts.ts`). Every button names
 * the account, so a screen reader hears which one it acts on.
 */
export function DeviceAccountList({
  accounts,
  pendingId,
  onSwitch,
  onSignOut,
}: DeviceAccountListProps) {
  if (accounts.length === 0) return null;
  const busy = pendingId !== null;

  return (
    <ul className="flex flex-col" aria-label="Other accounts">
      {accounts.map((account) => {
        const label = displayName(account);
        return (
          <li key={account.sessionId} className="flex items-center gap-1">
            <button
              type="button"
              className={switchClass}
              disabled={busy}
              aria-label={`Switch to ${label} (${account.email})`}
              onClick={() => onSwitch(account.sessionId)}
            >
              <UserAvatar user={account} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{label}</span>
                {label !== account.email ? (
                  <span className="truncate text-xs text-zinc-500">
                    {account.email}
                  </span>
                ) : null}
              </span>
            </button>
            <button
              type="button"
              className={signOutClass}
              disabled={busy}
              aria-label={`Sign out of ${account.email}`}
              onClick={() => onSignOut(account.sessionId)}
            >
              {pendingId === account.sessionId ? "…" : "Sign out"}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
