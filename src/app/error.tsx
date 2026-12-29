"use client"; // Error boundaries must be Client Components

import { ErrorFallback } from "@/components/error-pages/error-fallback";

type ErrorPageProps = {
  error: unknown;
  retry: () => void;
};

/**
 * The error page for anything that throws below the root layout (pages and
 * nested layouts). The header stays; this replaces the rest. It shows a
 * short message and a retry button, never the error itself.
 */
export default function ErrorPage({ error, retry }: ErrorPageProps) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-6 py-24">
      <ErrorFallback error={error} retry={retry} />
    </main>
  );
}
