import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminUserSessions } from "@/components/admin/admin-user-sessions";
import {
  ADMIN_PATH,
  adminUserPath,
  banLabel,
  banState,
  formatAdminDate,
} from "@/lib/admin";
import { getUserForAdmin, listUserSessionsForAdmin } from "@/lib/admin-session";
import { toAdminSessionRows } from "@/lib/admin-sessions";
import { requireAdmin } from "@/lib/session";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: `User · Admin · ${siteConfig.name}`,
  robots: { index: false },
};

const linkClass =
  "rounded-sm text-sm font-medium text-zinc-900 underline focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:text-zinc-100";

/**
 * One user in the admin area: who they are, their ban state and their
 * unexpired sessions (device, signed in, last active, expiry; never a
 * token), with "Sign out everywhere" to end all of them without a ban.
 * Only users with the app `admin` role get here (`requireAdmin()`); an
 * unknown id is a 404. Better Auth checks the role again on every lookup
 * and on the sign-out.
 */
export default async function AdminUserPage({
  params,
}: PageProps<"/admin/users/[id]">) {
  const { id } = await params;
  const session = await requireAdmin({ callbackURL: adminUserPath(id) });
  const user = await getUserForAdmin(id);
  if (!user) notFound();
  const sessions = await listUserSessionsForAdmin(user.id);
  if (!sessions) notFound();
  const rows = toAdminSessionRows(sessions);
  const label = user.name.trim() || user.email;
  const isYou = user.id === session.user.id;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={ADMIN_PATH} className={linkClass}>
          ← All users
        </Link>
      </div>
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{label}</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          {user.email} · Joined {formatAdminDate(user.createdAt)} ·{" "}
          {banLabel(banState(user))}
        </p>
      </div>
      <AdminUserSessions
        userId={user.id}
        label={label}
        rows={rows}
        canRevoke={!isYou}
      />
    </div>
  );
}
