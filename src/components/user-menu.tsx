"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import {
  listSignedInAccounts,
  signOutAccount,
  switchAccount,
} from "@/app/actions/accounts";
import { UserAvatar } from "@/components/user-avatar";
import { ADMIN_PATH, isAppAdmin } from "@/lib/admin";
import { authClient } from "@/lib/auth-client";
import { DEFAULT_AUTH_REDIRECT } from "@/lib/auth-validation";
import {
  ACCOUNT_NOT_AVAILABLE_MESSAGE,
  ADD_ACCOUNT_PATH,
  type DeviceAccount,
  MAXIMUM_DEVICE_SESSIONS,
} from "@/lib/multi-session";
import { displayName, type DisplayUser } from "@/lib/user-display";

const itemClass =
  "block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-zinc-100 focus-visible:bg-zinc-100 focus-visible:outline-none disabled:opacity-60 dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800";

/**
 * The signed-in user's button in the header and the menu it opens, with
 * links to the dashboard and settings and a sign-out button. Users with the
 * app `admin` role also get a link to `/admin` (the page checks the role
 * again on the server).
 *
 * When it opens it asks the server for the other accounts signed in in this
 * browser (`listSignedInAccounts`) and offers to switch to one, to add
 * another (up to `MAXIMUM_DEVICE_SESSIONS`), and to sign out of this
 * account or of all of them. Switching and signing out of one go through
 * server actions with a session id, never a token (see `multi-session.ts`);
 * then `onSessionChange` refreshes the header's session and the page
 * reloads its server data.
 *
 * Built as a disclosure (a button with `aria-expanded` that shows a list of
 * links), which needs no custom arrow-key handling. Escape and a click
 * outside close it.
 */
export function UserMenu({
  user,
  onSessionChange,
}: {
  user: DisplayUser & { role?: string | null };
  /** Called after switching accounts, to refetch the session. */
  onSessionChange?: () => unknown;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<DeviceAccount[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const otherAccountsId = useId();
  const label = displayName(user);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // Ask for the accounts each time the menu opens, so the list is current.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listSignedInAccounts().then(
      (list) => {
        if (!cancelled) setAccounts(list);
      },
      () => {
        // Without the list the menu still offers this account's actions.
        if (!cancelled) setAccounts(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open]);

  const current = accounts?.find((account) => account.current) ?? null;
  const others = accounts?.filter((account) => !account.current) ?? [];
  const atLimit = (accounts?.length ?? 1) >= MAXIMUM_DEVICE_SESSIONS;

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    setError(null);
    try {
      // Signs out of every account in this browser.
      const { error } = await authClient.signOut();
      if (error) throw error;
      setOpen(false);
      router.push("/");
      // Server components rendered for the signed-in user must re-render.
      router.refresh();
    } catch {
      setError("Could not sign out. Try again.");
    } finally {
      setSigningOut(false);
    }
  }

  /** Switches to `account`, or signs out of it, then reloads the session. */
  async function changeAccount(
    account: DeviceAccount,
    action: typeof switchAccount,
  ) {
    if (busy) return;
    setBusy(account.sessionId);
    setError(null);
    try {
      const result = await action(account.sessionId);
      if (!result.ok) {
        setError(result.error);
        setAccounts((list) =>
          list ? list.filter((a) => a.sessionId !== account.sessionId) : list,
        );
        return;
      }
      setOpen(false);
      await onSessionChange?.();
      router.push(DEFAULT_AUTH_REDIRECT);
      router.refresh();
    } catch {
      setError(ACCOUNT_NOT_AVAILABLE_MESSAGE);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-2 rounded-full p-0.5 pr-2 text-sm hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:hover:bg-zinc-800"
      >
        <UserAvatar user={user} />
        <span className="max-w-40 truncate" data-testid="user-label">
          {label}
        </span>
        <span className="sr-only">, account menu</span>
      </button>
      <div
        id={menuId}
        hidden={!open}
        className="bg-background absolute right-0 z-10 mt-2 w-56 rounded-lg border border-zinc-200 p-1 shadow-lg dark:border-zinc-800"
      >
        {user.name?.trim() ? (
          <p className="truncate px-3 py-2 text-xs text-zinc-500">
            {user.email}
          </p>
        ) : null}
        <ul className="flex flex-col">
          <li>
            <Link
              href="/dashboard"
              className={itemClass}
              onClick={() => setOpen(false)}
            >
              Dashboard
            </Link>
          </li>
          <li>
            <Link
              href="/settings"
              className={itemClass}
              onClick={() => setOpen(false)}
            >
              Settings
            </Link>
          </li>
          {isAppAdmin(user.role) ? (
            <li>
              <Link
                href={ADMIN_PATH}
                className={itemClass}
                onClick={() => setOpen(false)}
              >
                Admin
              </Link>
            </li>
          ) : null}
        </ul>
        {others.length > 0 ? (
          <div className="mt-1 border-t border-zinc-200 pt-1 dark:border-zinc-800">
            <p
              id={otherAccountsId}
              className="px-3 py-1 text-xs font-medium text-zinc-500"
            >
              Other accounts
            </p>
            <ul aria-labelledby={otherAccountsId} className="flex flex-col">
              {others.map((account) => (
                <li key={account.sessionId}>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => changeAccount(account, switchAccount)}
                    className={itemClass}
                  >
                    <span className="block truncate">
                      {busy === account.sessionId
                        ? "Switching…"
                        : `Switch to ${displayName(account)}`}
                    </span>
                    <span className="block truncate text-xs text-zinc-500">
                      {account.email}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <ul className="mt-1 flex flex-col border-t border-zinc-200 pt-1 dark:border-zinc-800">
          <li>
            {atLimit ? (
              <p className="px-3 py-2 text-xs text-zinc-500">
                You can be signed in to {MAXIMUM_DEVICE_SESSIONS} accounts at
                once.
              </p>
            ) : (
              <Link
                href={ADD_ACCOUNT_PATH}
                className={itemClass}
                onClick={() => setOpen(false)}
              >
                Add another account
              </Link>
            )}
          </li>
          {current && others.length > 0 ? (
            <li>
              <button
                type="button"
                disabled={busy !== null || signingOut}
                onClick={() => changeAccount(current, signOutAccount)}
                className={itemClass}
              >
                {busy === current.sessionId
                  ? "Signing out…"
                  : `Sign out of ${label}`}
              </button>
            </li>
          ) : null}
          <li>
            <button
              type="button"
              onClick={signOut}
              disabled={signingOut || busy !== null}
              className={itemClass}
            >
              {signingOut
                ? "Signing out…"
                : others.length > 0
                  ? "Sign out of all accounts"
                  : "Sign out"}
            </button>
          </li>
        </ul>
        {error ? (
          <p role="alert" className="px-3 py-2 text-xs text-red-600">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
