/**
 * What the 404 and error pages say, in one place (pure, shared by the
 * pages and their tests). The error pages never show what was thrown: a
 * Server Component error only reaches the browser as a generic message and a
 * `digest` (a hash Next.js also writes to the server log), and a Client
 * Component error keeps its original message, which can hold anything. So
 * the pages show fixed copy and, at most, the digest as a reference.
 */
export const NOT_FOUND_COPY = {
  title: "Page not found",
  message: "The page you are looking for does not exist or has moved.",
} as const;

export const ERROR_COPY = {
  title: "Something went wrong",
  message:
    "An unexpected error stopped this page from loading. Try again, or come back in a moment.",
  retry: "Try again",
} as const;

/** Next.js digests are short hashes; anything else is not shown. */
const DIGEST_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The reference to show on the error page: the error's `digest` when it
 * looks like one Next.js made, so support can match it to the server log.
 * Never the message, the stack or any other field.
 */
export function errorReference(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const digest: unknown = (error as { digest?: unknown }).digest;
  return typeof digest === "string" && DIGEST_PATTERN.test(digest)
    ? digest
    : undefined;
}
