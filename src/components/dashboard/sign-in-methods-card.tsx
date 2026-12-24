import Link from "next/link";
import type { SignInMethodsSummary } from "@/lib/sign-in-methods";

const linkClass =
  "rounded-sm font-medium text-zinc-900 underline focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:text-zinc-100";

/**
 * The ways the user can sign in, each marked linked or not (see
 * `summarizeSignInMethods`), with an empty state when none are linked and a
 * link to settings, where they are managed.
 */
export function SignInMethodsCard({
  summary,
}: {
  summary: SignInMethodsSummary;
}) {
  const { methods, linkedCount } = summary;

  return (
    <section
      aria-labelledby="sign-in-methods-heading"
      className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-6 dark:border-zinc-800"
    >
      <div className="flex flex-col gap-1">
        <h2 id="sign-in-methods-heading" className="text-lg font-semibold">
          Sign-in methods
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {linkedCount === 0
            ? "No sign-in methods are linked to this account yet."
            : `${linkedCount} of ${methods.length} linked.`}
        </p>
      </div>
      <ul className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800">
        {methods.map((method) => (
          <li
            key={method.providerId}
            data-provider={method.providerId}
            className="flex items-center justify-between gap-4 py-2 text-sm"
          >
            <span>{method.label}</span>
            {method.linked ? (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                Linked
              </span>
            ) : (
              <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
                Not linked
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Manage sign-in methods in{" "}
        <Link href="/settings/accounts" className={linkClass}>
          settings
        </Link>
        .
      </p>
    </section>
  );
}
