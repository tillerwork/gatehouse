import Link from "next/link";
import { UserAvatar } from "@/components/user-avatar";
import type { DisplayUser } from "@/lib/user-display";

export type ProfileUser = DisplayUser & { emailVerified: boolean };

const linkClass =
  "rounded-sm font-medium text-zinc-900 underline focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:text-zinc-100";

/**
 * The signed-in user's profile on the dashboard: avatar (or initials), name,
 * email and whether the email is verified. A missing name gets an empty
 * state instead of a blank line.
 */
export function ProfileCard({ user }: { user: ProfileUser }) {
  const name = user.name?.trim();

  return (
    <section
      aria-labelledby="profile-heading"
      className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-6 dark:border-zinc-800"
    >
      <h2 id="profile-heading" className="text-lg font-semibold">
        Profile
      </h2>
      <div className="flex items-center gap-4">
        <UserAvatar user={user} size="lg" />
        <div className="flex min-w-0 flex-col gap-1">
          {name ? (
            <p className="truncate font-medium">{name}</p>
          ) : (
            <p className="text-zinc-500" data-testid="profile-no-name">
              No name on your profile yet.
            </p>
          )}
          <p className="flex flex-wrap items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
            <span className="truncate">{user.email}</span>
            <VerifiedBadge verified={user.emailVerified} />
          </p>
        </div>
      </div>
      {!user.emailVerified && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Your email address is not verified yet. Look for the verification link
          we sent to {user.email}.
        </p>
      )}
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Manage your account in{" "}
        <Link href="/settings" className={linkClass}>
          settings
        </Link>
        .
      </p>
    </section>
  );
}

function VerifiedBadge({ verified }: { verified: boolean }) {
  return verified ? (
    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
      Verified
    </span>
  ) : (
    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
      Not verified
    </span>
  );
}
