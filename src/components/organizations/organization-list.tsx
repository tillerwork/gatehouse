"use client";

import { useSwitchOrganization } from "@/components/organizations/use-switch-organization";
import type { OrganizationSummary } from "@/lib/organizations";

const switchButtonClass =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800";

type OrganizationListProps = {
  organizations: (OrganizationSummary & { active: boolean })[];
};

/**
 * The signed-in user's organizations, with an "Active" marker on the one
 * this session works in and a "Switch" button on each of the others.
 */
export function OrganizationList({ organizations }: OrganizationListProps) {
  const { switchTo, pendingId, error } = useSwitchOrganization();

  if (organizations.length === 0) {
    return (
      <p className="text-zinc-600 dark:text-zinc-400">
        You are not in any organization yet. Create one below.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div role="alert" aria-live="assertive">
        {error ? (
          <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
        ) : null}
      </div>
      <ul className="flex flex-col divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
        {organizations.map((org) => (
          <li
            key={org.id}
            className="flex items-center justify-between gap-4 p-4"
            aria-current={org.active ? "true" : undefined}
          >
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{org.name}</span>
              <span className="truncate text-sm text-zinc-600 dark:text-zinc-400">
                {org.slug}
              </span>
            </div>
            {org.active ? (
              <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium dark:bg-zinc-800">
                Active
              </span>
            ) : (
              <button
                type="button"
                className={switchButtonClass}
                aria-label={`Switch to ${org.name}`}
                disabled={pendingId !== null}
                onClick={() => void switchTo(org.id)}
              >
                {pendingId === org.id ? "Switching…" : "Switch"}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
