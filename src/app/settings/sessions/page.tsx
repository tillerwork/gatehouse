import type { Metadata } from "next";
import Link from "next/link";
import { SessionsManager } from "@/components/settings/sessions-manager";
import { listActiveSessions, requireSession } from "@/lib/session";
import {
  SESSIONS_SETTINGS_PATH,
  sessionsSummary,
  toSessionRows,
} from "@/lib/session-list";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: `Sessions · ${siteConfig.name}`,
};

const linkClass =
  "rounded-sm text-sm font-medium text-zinc-900 underline focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:text-zinc-100";

/**
 * Where the user is signed in: one row per unexpired session with the
 * device, the sign-in time and a "This device" marker, plus Revoke for each
 * other session and "Sign out all other sessions". Better Auth only lists
 * sessions to a recent sign-in (within a day); an older session is asked to
 * sign in again first.
 */
export default async function SessionsSettingsPage() {
  await requireSession({ callbackURL: SESSIONS_SETTINGS_PATH });
  const result = await listActiveSessions();
  const rows = result.status === "ok" ? toSessionRows(result.sessions) : [];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href="/settings" className={linkClass}>
          Back to settings
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Sessions</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          {result.status === "ok"
            ? sessionsSummary(rows)
            : "For your security, sign out and sign in again to see where you are signed in."}
        </p>
      </div>
      {result.status === "ok" ? <SessionsManager rows={rows} /> : null}
    </div>
  );
}
