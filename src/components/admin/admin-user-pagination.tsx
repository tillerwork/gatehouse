import Link from "next/link";
import { type AdminUserQuery, adminUsersURL } from "@/lib/admin";

const linkClass =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:border-zinc-700 dark:hover:bg-zinc-900";

/** Previous and Next links for the admin list, keeping the search. */
export function AdminUserPagination({
  query,
  pages,
}: {
  query: AdminUserQuery;
  pages: number;
}) {
  if (pages <= 1 && query.page <= 1) return null;
  // Past the last page (a stale link), Previous goes to the last page.
  const previous = Math.min(query.page - 1, pages);
  return (
    <nav
      aria-label="Pages"
      className="flex items-center justify-between gap-4 text-sm"
    >
      {query.page > 1 ? (
        <Link
          href={adminUsersURL({ ...query, page: previous })}
          className={linkClass}
          rel="prev"
        >
          Previous
        </Link>
      ) : (
        <span />
      )}
      <span className="text-zinc-600 dark:text-zinc-400">
        Page {query.page} of {pages}
      </span>
      {query.page < pages ? (
        <Link
          href={adminUsersURL({ ...query, page: query.page + 1 })}
          className={linkClass}
          rel="next"
        >
          Next
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
