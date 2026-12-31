import type { Metadata } from "next";
import Link from "next/link";
import { ApiKeyList } from "@/components/settings/api-key-list";
import { CreateApiKeyForm } from "@/components/settings/create-api-key-form";
import { listApiKeys } from "@/lib/api-key-session";
import {
  API_KEY_HEADER,
  API_KEYS_SETTINGS_PATH,
  toApiKeyRows,
} from "@/lib/api-keys";
import { requireSession } from "@/lib/session";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: `API keys · ${siteConfig.name}`,
};

const linkClass =
  "rounded-sm text-sm font-medium text-zinc-900 underline focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:text-zinc-100";

/**
 * The user's API keys for scripts: the list (never the keys themselves) and
 * the create form, which shows a new key once. See `api-keys.ts`.
 */
export default async function ApiKeysSettingsPage() {
  await requireSession({ callbackURL: API_KEYS_SETTINGS_PATH });
  const rows = toApiKeyRows(await listApiKeys());

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <Link href="/settings" className={linkClass}>
          Back to settings
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">API keys</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          Let scripts call this app&apos;s API as you, without signing in. Send
          a key in the <code>{API_KEY_HEADER}</code> header, for example to{" "}
          <code>/api/me</code>. Anyone with a key can use it, so delete keys you
          no longer need.
        </p>
      </div>
      <section
        aria-labelledby="api-key-list-heading"
        className="flex flex-col gap-4"
      >
        <h2 id="api-key-list-heading" className="text-lg font-medium">
          Your keys
        </h2>
        <ApiKeyList rows={rows} />
      </section>
      <CreateApiKeyForm />
    </div>
  );
}
