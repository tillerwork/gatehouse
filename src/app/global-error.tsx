"use client"; // Error boundaries must be Client Components

import "./globals.css";
import { ErrorFallback } from "@/components/error-pages/error-fallback";
import { ERROR_COPY } from "@/lib/error-pages";
import { siteConfig } from "@/lib/site";

type GlobalErrorProps = {
  error: unknown;
  retry: () => void;
};

/**
 * The last-resort error page, for errors in the root layout itself (such as
 * the header). It replaces the root layout, so it brings its own `<html>`,
 * `<body>` and styles, and a React `<title>` because error boundaries cannot
 * export `metadata`.
 */
export default function GlobalError({ error, retry }: GlobalErrorProps) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col font-sans">
        <title>{`${ERROR_COPY.title} · ${siteConfig.name}`}</title>
        <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-6 py-24">
          <ErrorFallback error={error} retry={retry} />
        </main>
      </body>
    </html>
  );
}
