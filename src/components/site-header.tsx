"use client";

import Link from "next/link";
import { OrganizationSwitcher } from "@/components/organizations/organization-switcher";
import { UserMenu } from "@/components/user-menu";
import { authClient } from "@/lib/auth-client";
import { siteConfig } from "@/lib/site";

/**
 * The header on every page: the site name, and either a "Sign in" link or
 * the signed-in user's organization switcher and menu.
 *
 * It reads the session on the client with `useSession()` rather than on the
 * server, so it updates as soon as the user signs in or out (Better Auth
 * refreshes the session store after those calls) and pages under the root
 * layout stay statically renderable.
 */
export function SiteHeader() {
  const { data: session, isPending, refetch } = authClient.useSession();

  return (
    <header className="border-b border-zinc-200 dark:border-zinc-800">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-4 px-6">
        <Link
          href="/"
          className="rounded-sm text-sm font-semibold tracking-tight focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none"
        >
          {siteConfig.name}
        </Link>
        <HeaderAccount
          session={session}
          isPending={isPending}
          onSessionChange={refetch}
        />
      </div>
    </header>
  );
}

type HeaderAccountProps = {
  session: ReturnType<typeof authClient.useSession>["data"];
  isPending: boolean;
  /** Refetches the session, after switching to another signed-in account. */
  onSessionChange?: () => unknown;
};

function HeaderAccount({
  session,
  isPending,
  onSessionChange,
}: HeaderAccountProps) {
  if (session?.user) {
    return (
      <div className="flex items-center gap-2">
        <OrganizationSwitcher
          activeOrganizationId={session.session.activeOrganizationId}
        />
        <UserMenu user={session.user} onSessionChange={onSessionChange} />
      </div>
    );
  }
  if (isPending) {
    // Same size as the menu button, so the header does not shift on load.
    return (
      <span
        aria-hidden="true"
        data-testid="session-pending"
        className="size-8 animate-pulse rounded-full bg-zinc-200 dark:bg-zinc-800"
      />
    );
  }
  return (
    <Link
      href="/sign-in"
      className="rounded-md px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:hover:bg-zinc-800"
    >
      Sign in
    </Link>
  );
}
