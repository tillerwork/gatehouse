"use client";

import { useEffect } from "react";
import { RecoveryLinks } from "@/components/error-pages/recovery-links";
import { ERROR_COPY, errorReference } from "@/lib/error-pages";

type ErrorFallbackProps = {
  /** The value that was thrown. Only its digest is ever shown. */
  error: unknown;
  /** Next.js's `retry()`: re-fetches and re-renders the failed segment. */
  retry: () => void;
};

/**
 * The body of `error.tsx` and `global-error.tsx`: a short message, a retry
 * button and the ways back. It never renders the error's message or stack,
 * in development or in production (see `lib/error-pages.ts`).
 */
export function ErrorFallback({ error, retry }: ErrorFallbackProps) {
  const reference = errorReference(error);

  useEffect(() => {
    // Next.js already logs server errors on the server. Log in development
    // only, so production consoles carry no error details; send the error
    // to an error reporting service here if you add one.
    if (process.env.NODE_ENV === "development") console.error(error);
  }, [error]);

  return (
    <div role="alert" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">
          {ERROR_COPY.title}
        </h1>
        <p className="text-zinc-600 dark:text-zinc-400">{ERROR_COPY.message}</p>
        {reference ? (
          <p className="text-sm text-zinc-500">
            Reference: <code>{reference}</code>
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => retry()}
          className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-700 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          {ERROR_COPY.retry}
        </button>
        <RecoveryLinks />
      </div>
    </div>
  );
}
