import Link from "next/link";
import {
  ADMIN_PATH,
  type AdminUserQuery,
  MAX_SEARCH_LENGTH,
} from "@/lib/admin";

const inputClass =
  "rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700";

const buttonClass =
  "rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-700 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300";

/**
 * Searches the admin list. A plain GET form to `/admin`, so the search is
 * in the URL (shareable, and back/forward work) and needs no JavaScript.
 * Searching starts again at page 1.
 */
export function AdminUserSearch({ query }: { query: AdminUserQuery }) {
  return (
    <form
      action={ADMIN_PATH}
      method="get"
      role="search"
      className="flex flex-wrap items-end gap-2"
    >
      <div className="flex grow flex-col gap-1">
        <label htmlFor="admin-search" className="text-sm font-medium">
          Search users
        </label>
        <input
          id="admin-search"
          name="q"
          type="search"
          defaultValue={query.search}
          maxLength={MAX_SEARCH_LENGTH}
          placeholder="ada@example.com"
          className={inputClass}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="admin-search-field" className="text-sm font-medium">
          By
        </label>
        <select
          id="admin-search-field"
          name="field"
          defaultValue={query.field}
          className={inputClass}
        >
          <option value="email">Email</option>
          <option value="name">Name</option>
        </select>
      </div>
      <button type="submit" className={buttonClass}>
        Search
      </button>
      {query.search ? (
        <Link
          href={ADMIN_PATH}
          className="rounded-sm px-2 py-2 text-sm underline focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none"
        >
          Clear
        </Link>
      ) : null}
    </form>
  );
}
