/**
 * Test-only. Never import this from app code.
 *
 * Better Auth rate-limits auth requests per client IP (see `rate-limit.ts`),
 * read from `x-forwarded-for`. Tests about something else (OAuth redirects,
 * callbacks) send many requests in a row; giving each one its own address
 * keeps the limiter out of their way, the same as distinct visitors.
 * The limits themselves are proven in `auth.rate-limit.test.ts`.
 */

let counter = 0;

/** A new IPv4 address on every call (from 10.0.0.1 upward). */
export function nextTestClientIp(): string {
  counter += 1;
  const n = counter;
  return `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
}

/** Request headers that mark the request as coming from a new client IP. */
export function newClientIpHeaders(): Record<string, string> {
  return { "x-forwarded-for": nextTestClientIp() };
}
