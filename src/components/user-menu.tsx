"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { UserAvatar } from "@/components/user-avatar";
import { ADMIN_PATH, isAppAdmin } from "@/lib/admin";
import { authClient } from "@/lib/auth-client";
import { displayName, type DisplayUser } from "@/lib/user-display";

const itemClass =
  "block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-zinc-100 focus-visible:bg-zinc-100 focus-visible:outline-none disabled:opacity-60 dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800";

/**
 * The signed-in user's button in the header and the menu it opens, with
 * links to the dashboard and settings and a sign-out button. Users with the
 * app `admin` role also get a link to `/admin` (the page checks the role
 * again on the server).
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
  const [error, setError] = useState(false);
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

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    setError(false);
    try {
      const { error } = await authClient.signOut();
      if (error) throw error;
      setOpen(false);
      router.push("/");
      // Server components rendered for the signed-in user must re-render.
      router.refresh();
    } catch {
      setError(true);
    } finally {
      setSigningOut(false);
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
          <li>
            <button
              type="button"
              onClick={signOut}
              disabled={signingOut}
              className={itemClass}
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </li>
        </ul>
        {error ? (
          <p role="alert" className="px-3 py-2 text-xs text-red-600">
            Could not sign out. Try again.
          </p>
        ) : null}
      </div>
    </div>
  );
}
