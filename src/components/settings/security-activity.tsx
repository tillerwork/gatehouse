import type { SecurityActivityRow } from "@/lib/security-log";

/**
 * The recent activity section of `/settings/security`: the user's last
 * security events, newest first, each with when it happened, the device and
 * the IP address. Events worth a second look (a wrong two-factor code,
 * two-factor turned off) are marked. Server-rendered; nothing here changes
 * the account.
 */
export function SecurityActivity({
  rows,
}: {
  rows: readonly SecurityActivityRow[];
}) {
  if (rows.length === 0) {
    return (
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        No security activity yet.
      </p>
    );
  }

  return (
    <ol
      aria-label="Recent security activity"
      className="flex flex-col divide-y divide-zinc-200 rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800"
    >
      {rows.map((row) => (
        <li key={row.id} className="flex flex-col gap-0.5 px-4 py-3">
          <span className="text-sm font-medium">
            {row.warning ? (
              <span className="mr-1 text-amber-700 dark:text-amber-400">
                Check:
              </span>
            ) : null}
            {row.label}
          </span>
          <span className="text-sm text-zinc-600 dark:text-zinc-400">
            <time dateTime={row.at}>{row.atLabel}</time>
            {" · "}
            {row.device}
            {row.ipAddress ? ` · ${row.ipAddress}` : null}
          </span>
        </li>
      ))}
    </ol>
  );
}
