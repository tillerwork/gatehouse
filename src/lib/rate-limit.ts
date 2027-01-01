/**
 * Rate limits for the auth API (`/api/auth/*`), all in one place. Change the
 * numbers here; `authOptions` in `auth.ts` passes them to Better Auth.
 *
 * Better Auth counts requests per client IP and path in a rolling window:
 * a request is allowed while fewer than `max` requests were let through in
 * the last `window` seconds, and the window restarts with each allowed
 * request. Over the limit, the API answers 429 with an `X-Retry-After`
 * header (seconds until the next request is allowed) and the endpoint does
 * not run, so no email is sent and no password is checked.
 *
 * Counters live in the `rate_limit` table, so every server instance (and
 * every serverless invocation) shares them. Better Auth deletes expired rows
 * as it goes.
 *
 * Only HTTP requests are counted. Calls through `auth.api` on the server are
 * not, so keep the sign-in, sign-up, reset and verification flows on
 * `authClient` (they are today).
 *
 * The client IP comes from the `x-forwarded-for` header, which Vercel and
 * most hosts set to a single address. Better Auth ignores a header with a
 * chain of addresses (it could be spoofed) unless
 * `advanced.ipAddress.trustedProxies` lists the proxies; behind your own
 * proxy, set that or `advanced.ipAddress.ipAddressHeaders` in `auth.ts`.
 */

/** A limit: at most `max` requests per `window` seconds, per IP and path. */
export type RateLimitRule = {
  /** Length of the window, in seconds. */
  window: number;
  /** Requests allowed per IP and path within the window. */
  max: number;
};

/**
 * The limit for every auth endpoint without a stricter rule. Besides the
 * rules below, Better Auth keeps its own built-in 3 per 10 seconds for the
 * other `/sign-in/*` paths (OAuth), the magic link
 * plugin allows 5 a minute for opening links (`/magic-link/verify`), and its
 * two-factor plugin adds 3 per 10 seconds for every `/two-factor/*` path
 * (code checks, enabling, disabling, new backup codes). On top of that,
 * the plugin locks an account after 10 wrong codes in a row (see
 * `two-factor.ts`), so guessing codes from many IPs does not work either.
 */
export const defaultRateLimit = {
  window: 60,
  max: 100,
} as const satisfies RateLimitRule;

/**
 * Stricter limits for the endpoints attackers aim at. Keys are Better Auth
 * paths, relative to `/api/auth`.
 */
export const authRateLimitRules = {
  /** Password guessing and credential stuffing: 5 tries a minute. */
  "/sign-in/email": { window: 60, max: 5 },
  /** The same guessing, by username instead of email: 5 tries a minute. */
  "/sign-in/username": { window: 60, max: 5 },
  /** Mass account creation and verification-email floods: 5 per 10 minutes. */
  "/sign-up/email": { window: 10 * 60, max: 5 },
  /** Reset-email floods against someone's inbox: 3 per 10 minutes. */
  "/request-password-reset": { window: 10 * 60, max: 3 },
  /**
   * Sign-in links ("Email me a sign-in link") go to any address typed in,
   * so they could flood an inbox: 3 per 10 minutes. (Opening a link,
   * `/magic-link/verify`, keeps the plugin's own 5 a minute.)
   */
  "/sign-in/magic-link": { window: 10 * 60, max: 3 },
  /**
   * Sign-in codes ("Email me a code") also go to any address typed in, so
   * the same 3 per 10 minutes. Asking again replaces the previous code.
   */
  "/email-otp/send-verification-otp": { window: 10 * 60, max: 3 },
  /**
   * Entering a sign-in code: 3 tries a minute, as the plugin's own rule.
   * Each code also allows only 3 wrong tries before it is thrown away (see
   * `email-otp.ts`), so guessing a 6-digit code does not work from many
   * IPs either.
   */
  "/sign-in/email-otp": { window: 60, max: 3 },
  /**
   * Passkey sign-in answers: 10 a minute. Each answer needs a fresh
   * challenge and a signature from the user's authenticator, so this mostly
   * stops floods of made-up answers; it still leaves room for a user who
   * cancels the browser's dialog a few times. (Adding a passkey needs a
   * signed-in, fresh session and keeps the default limit.)
   */
  "/passkey/verify-authentication": { window: 60, max: 10 },
  /** Verification resends ("Send the link again"): 3 per 10 minutes. */
  "/send-verification-email": { window: 10 * 60, max: 3 },
  /**
   * Change-email links go to any address a signed-in user types, so a
   * stolen session could flood inboxes: 3 per 10 minutes.
   */
  "/change-email": { window: 10 * 60, max: 3 },
  /**
   * Account deletion checks the password, so it is a way to guess it from a
   * stolen session: 3 tries a minute.
   */
  "/delete-user": { window: 60, max: 3 },
  /**
   * Changing the password checks the current one, so it is a way to guess
   * it from a stolen session: 3 tries a minute (Better Auth's built-in rule
   * alone would allow 3 every 10 seconds).
   */
  "/change-password": { window: 60, max: 3 },
  /**
   * Invitation emails go to any address an owner or admin types, so a
   * stolen admin session could flood inboxes: 10 a minute. (Better Auth
   * also caps an organization at 100 pending invitations.)
   */
  "/organization/invite-member": { window: 60, max: 10 },
  /**
   * Device sign-in codes (`device-authorization.ts`): asking for one takes
   * no account, so a flood could fill the table with codes; 10 a minute.
   */
  "/device/code": { window: 60, max: 10 },
  /**
   * Polling for the device's session: 20 a minute, enough for a tool that
   * waits the 5-second interval (12 a minute) and retries a few times.
   * Each code also answers `slow_down` to a poll within the interval.
   * (Looking a code up on `/device` keeps the plugin's own 5 per 10
   * minutes, the codes' lifetime, so user codes cannot be guessed.)
   */
  "/device/token": { window: 60, max: 20 },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitedPath = keyof typeof authRateLimitRules;

/**
 * The `rateLimit` options for Better Auth. Enabled in every environment
 * (Better Auth would otherwise turn it on only in production), so local
 * development behaves like production and tests can prove the limits.
 */
export const rateLimitOptions = {
  enabled: true,
  storage: "database",
  ...defaultRateLimit,
  customRules: authRateLimitRules,
} as const;
