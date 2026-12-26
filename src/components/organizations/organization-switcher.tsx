"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useSwitchOrganization } from "@/components/organizations/use-switch-organization";
import { authClient } from "@/lib/auth-client";
import {
  activeOrganization,
  ORGANIZATIONS_SETTINGS_PATH,
} from "@/lib/organizations";

const itemClass =
  "flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-zinc-100 focus-visible:bg-zinc-100 focus-visible:outline-none disabled:opacity-60 dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800";

type OrganizationSwitcherProps = {
  /** The session's `activeOrganizationId`, from `useSession()`. */
  activeOrganizationId: string | null | undefined;
};

/**
 * The organization switcher in the header, for signed-in users who belong
 * to at least one organization. The button shows the active organization;
 * the menu lists the others to switch to, and links to
 * `/settings/organizations` to create or manage them.
 *
 * Built as a disclosure, like the account menu: Escape and a click outside
 * close it. Users with no organization see nothing here; they find
 * organizations under Settings.
 */
export function OrganizationSwitcher({
  activeOrganizationId,
}: OrganizationSwitcherProps) {
  const { data: organizations } = authClient.useListOrganizations();
  const { switchTo, pendingId, error } = useSwitchOrganization();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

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

  if (!organizations || organizations.length === 0) return null;

  const active = activeOrganization(organizations, activeOrganizationId);

  async function onSelect(organizationId: string) {
    if (organizationId === active?.id) {
      setOpen(false);
      return;
    }
    if (await switchTo(organizationId)) setOpen(false);
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Organization: ${active?.name ?? "none chosen"}`}
        onClick={() => setOpen((value) => !value)}
        className="flex max-w-48 items-center gap-1 rounded-md px-2 py-1.5 text-sm hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:hover:bg-zinc-800"
      >
        <span className="truncate" data-testid="active-organization">
          {active?.name ?? "Choose organization"}
        </span>
        <span aria-hidden="true" className="text-zinc-500">
          ▾
        </span>
      </button>
      <div
        id={menuId}
        hidden={!open}
        className="bg-background absolute right-0 z-10 mt-2 w-60 rounded-lg border border-zinc-200 p-1 shadow-lg dark:border-zinc-800"
      >
        <p className="px-3 py-2 text-xs text-zinc-500">Organizations</p>
        <ul className="flex flex-col">
          {organizations.map((org) => (
            <li key={org.id}>
              <button
                type="button"
                className={itemClass}
                aria-current={org.id === active?.id ? "true" : undefined}
                disabled={pendingId !== null}
                onClick={() => void onSelect(org.id)}
              >
                <span className="truncate">{org.name}</span>
                {org.id === active?.id ? (
                  <span aria-hidden="true">✓</span>
                ) : null}
              </button>
            </li>
          ))}
          <li className="mt-1 border-t border-zinc-200 pt-1 dark:border-zinc-800">
            <Link
              href={ORGANIZATIONS_SETTINGS_PATH}
              className={itemClass}
              onClick={() => setOpen(false)}
            >
              Manage organizations
            </Link>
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
