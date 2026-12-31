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
  toAdminSessionRows,
} from "@/lib/admin";
import {
  getUserForAdmin,
  listUserSessionsForAdmin,
  requireAdmin,
} from "@/lib/session";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: `User · Admin · ${siteConfig.name}`,
  robots: { index: false },
};

const linkClass =
  "rounded-sm text-sm font-medium text-zinc-900 underline focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:text-zinc-100";

/**
 * One user in the admin area: who they are and where they are signed in,
 * with "Sign out everywhere" for an account that may be compromised but
 * should not be banned. Only app admins get here (`requireAdmin()`, a 404
 * for anyone else); an unknown id is a 404 too. Sessions come from
 * `listUserSessionsForAdmin()` without their tokens, and the button's
 * server action and Better Auth check the role again.
 */
export default async function AdminUserPage({
  params,
}: PageProps<"/admin/users/[id]">) {
  const { id } = await params;
  const session = await requireAdmin({ callbackURL: adminUserPath(id) });
  const user = await getUserForAdmin(id);
  if (!user) notFound();
  const sessions = await listUserSessionsForAdmin(user.id);
  const rows = toAdminSessionRows(sessions);
  const label = user.name.trim() || user.email;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href={ADMIN_PATH} className={linkClass}>
          Back to all users
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{label}</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          {user.email} · Joined {formatAdminDate(user.createdAt)} ·{" "}
          {banLabel(banState(user))}
        </p>
      </div>
      <AdminUserSessions
        userId={user.id}
        userLabel={label}
        rows={rows}
        isYou={user.id === session.user.id}
      />
    </div>
  );
}
