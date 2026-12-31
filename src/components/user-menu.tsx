"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { signOutAccount, switchAccount } from "@/app/device-accounts/actions";
import { DeviceAccountList } from "@/components/device-account-list";
import { UserAvatar } from "@/components/user-avatar";
import { ADMIN_PATH, isAppAdmin } from "@/lib/admin";
import { authClient } from "@/lib/auth-client";
import {
  ADD_ACCOUNT_PATH,
  AFTER_SWITCH_PATH,
  canAddAccount,
  DEVICE_ACCOUNT_ERRORS,
  DEVICE_ACCOUNTS_API_PATH,
  type DeviceAccount,
  type DeviceAccountActionResult,
  MAXIMUM_DEVICE_ACCOUNTS,
} from "@/lib/device-accounts";
import { loadPage } from "@/lib/page-navigation";
import { displayName, type DisplayUser } from "@/lib/user-display";

const itemClass =
  "block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-zinc-100 focus-visible:bg-zinc-100 focus-visible:outline-none disabled:opacity-60 dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800";

/** The accounts this browser is signed in to, or `null` if not known. */
async function fetchDeviceAccounts(): Promise<DeviceAccount[] | null> {
  try {
    const response = await fetch(DEVICE_ACCOUNTS_API_PATH, {
      cache: "no-store",
    });
    if (!response.ok) return null;
    const { accounts } = (await response.json()) as {
      accounts?: DeviceAccount[];
    };
    return Array.isArray(accounts) ? accounts : null;
  } catch {
    return null;
  }
}

/**
 * The signed-in user's button in the header and the menu it opens, with
 * links to the dashboard and settings and a sign-out button. Users with the
 * app `admin` role also get a link to `/admin` (the page checks the role
 * again on the server).
 *
 * The menu also lists the other accounts this browser is signed in to
 * (`DeviceAccountList`, read from `/api/device-accounts` when it opens),
 * switches to one or signs out of one through the device-account server
 * actions, and offers "Add another account" (`/sign-in?addAccount=1`) while
 * there is room. With other accounts, "Sign out" becomes "Sign out of this
 * account" plus "Sign out of all accounts". A switch loads the dashboard
 * afresh, so nothing shown for the previous account stays on screen.
 *
 * Built as a disclosure (a button with `aria-expanded` that shows a list of
 * links), which needs no custom arrow-key handling. Escape and a click
 * outside close it.
 */
export function UserMenu({
  user,
}: {
  user: DisplayUser & { role?: string | null };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<DeviceAccount[] | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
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

  // Read the accounts each time the menu opens, so the list is current.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetchDeviceAccounts().then((found) => {
      if (!cancelled) setAccounts(found);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const current = accounts?.find((account) => account.current) ?? null;
  const others = accounts?.filter((account) => !account.current) ?? [];
  const busy = signingOut || pendingId !== null;

  async function signOutEverywhere() {
    if (busy) return;
    setSigningOut(true);
    setError(null);
    try {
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

  /** Runs a device-account action, then loads the dashboard afresh. */
  async function runAccountAction(
    sessionId: string,
    action: (sessionId: string) => Promise<DeviceAccountActionResult>,
  ) {
    if (busy) return;
    setPendingId(sessionId);
    setError(null);
    try {
      const result = await action(sessionId);
      if (!result.ok) {
        setError(result.error);
        setAccounts(await fetchDeviceAccounts());
        setPendingId(null);
        return;
      }
      // Stay pending while the page reloads as the new account.
      loadPage(AFTER_SWITCH_PATH);
    } catch {
      setError(DEVICE_ACCOUNT_ERRORS.failed);
      setPendingId(null);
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
        className="bg-background absolute right-0 z-10 mt-2 w-64 rounded-lg border border-zinc-200 p-1 shadow-lg dark:border-zinc-800"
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
        <div className="mt-1 border-t border-zinc-200 pt-1 dark:border-zinc-800">
          {others.length > 0 ? (
            <p className="px-3 pt-2 pb-1 text-xs font-medium text-zinc-500">
              Switch account
            </p>
          ) : null}
          <DeviceAccountList
            accounts={others}
            pendingId={pendingId}
            onSwitch={(id) => runAccountAction(id, switchAccount)}
            onSignOut={(id) => runAccountAction(id, signOutAccount)}
          />
          <ul className="flex flex-col">
            <li>
              {canAddAccount(accounts?.length ?? 1) ? (
                <Link
                  href={ADD_ACCOUNT_PATH}
                  className={itemClass}
                  onClick={() => setOpen(false)}
                >
                  Add another account
                </Link>
              ) : (
                <p className="px-3 py-2 text-xs text-zinc-500">
                  You can be signed in to up to {MAXIMUM_DEVICE_ACCOUNTS}{" "}
                  accounts here.
                </p>
              )}
            </li>
            {current && others.length > 0 ? (
              <>
                <li>
                  <button
                    type="button"
                    onClick={() =>
                      runAccountAction(current.sessionId, signOutAccount)
                    }
                    disabled={busy}
                    className={itemClass}
                  >
                    {pendingId === current.sessionId
                      ? "Signing out…"
                      : "Sign out of this account"}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={signOutEverywhere}
                    disabled={busy}
                    className={itemClass}
                  >
                    {signingOut ? "Signing out…" : "Sign out of all accounts"}
                  </button>
                </li>
              </>
            ) : (
              <li>
                <button
                  type="button"
                  onClick={signOutEverywhere}
                  disabled={busy}
                  className={itemClass}
                >
                  {signingOut ? "Signing out…" : "Sign out"}
                </button>
              </li>
            )}
          </ul>
        </div>
        {error ? (
          <p role="alert" className="px-3 py-2 text-xs text-red-600">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
