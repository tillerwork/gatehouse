import type { Metadata } from "next";
import { AdminUserList } from "@/components/admin/admin-user-list";
import { AdminUserPagination } from "@/components/admin/admin-user-pagination";
import { AdminUserSearch } from "@/components/admin/admin-user-search";
import { banState, pageCount, parseAdminUserQuery } from "@/lib/admin";
import { listUsersForAdmin, requireAdmin } from "@/lib/session";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: `Admin · ${siteConfig.name}`,
  robots: { index: false },
};

/**
 * The admin area: every user, newest first, 20 to a page, searchable by
 * email or name (`?q=`, `?field=`, `?page=`). Admins can ban a user with a
 * reason and an optional expiry, and unban them. Only users with the app
 * `admin` role get here (`requireAdmin()`); the ban and unban actions and
 * Better Auth check the role again.
 */
export default async function AdminPage({ searchParams }: PageProps<"/admin">) {
  const session = await requireAdmin();
  const query = parseAdminUserQuery(await searchParams);
  const { users, total } = await listUsersForAdmin(query);
  const now = new Date();
  const rows = users.map((user) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
    isYou: user.id === session.user.id,
    ban: banState(user, now),
  }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          {total === 1 ? "1 user" : `${total} users`}
          {query.search ? ` matching “${query.search}”` : ""}. Banning a user
          signs them out everywhere and stops them from signing in.
        </p>
      </div>
      <AdminUserSearch query={query} />
      <AdminUserList rows={rows} />
      <AdminUserPagination query={query} pages={pageCount(total)} />
    </div>
  );
}
