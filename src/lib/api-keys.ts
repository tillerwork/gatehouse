/**
 * Shared pieces of the API key flow (pure, shared by client and server).
 *
 * Users create API keys on `/settings/api-keys` and send one in the
 * `x-api-key` header to call the app's own API routes from a script, without
 * a browser session. The example route is `GET /api/me`.
 *
 * - Keys are made by Better Auth's API key plugin (`@better-auth/api-key`,
 *   options in `api-key-plugin.ts`): `API_KEY_PREFIX` plus 64 random
 *   letters. Only a hash is stored; the full key is in the answer to the
 *   create request and nowhere else, so the page shows it once, right after
 *   it is made. Lists show the first `API_KEY_START_LENGTH` characters
 *   (`start`) so the user can tell keys apart.
 * - A key has a name (`validateApiKeyName()`) and an optional expiry
 *   (`API_KEY_EXPIRY_OPTIONS`); an expired key stops working and is deleted.
 * - A key only works on routes that check it (`withApiKey()` in
 *   `api-key-session.ts`). It never signs anyone in to the auth API:
 *   `enableSessionForAPIKeys` stays off, so a leaked key cannot change the
 *   password, email or two-factor settings.
 * - Each key may be used `API_KEY_RATE_LIMIT.maxRequests` times per
 *   `API_KEY_RATE_LIMIT.timeWindowMs`; over that the route answers 429.
 */

/** Where `/settings` links to. */
export const API_KEYS_SETTINGS_PATH = "/settings/api-keys";

/** The request header that carries a key. */
export const API_KEY_HEADER = "x-api-key";

/** Every key starts with this, so people (and secret scanners) can spot one. */
export const API_KEY_PREFIX = "gth_";

/** Random letters after the prefix. */
export const API_KEY_RANDOM_LENGTH = 64;

/** How much of a key lists show: the prefix and the first 4 random letters. */
export const API_KEY_START_LENGTH = API_KEY_PREFIX.length + 4;

/** Longest name, in characters (after trimming). */
export const API_KEY_NAME_MAX_LENGTH = 32;

/** Per-key limit for API routes: 60 requests a minute. */
export const API_KEY_RATE_LIMIT = {
  timeWindowMs: 60 * 1000,
  maxRequests: 60,
} as const;

/** The longest expiry the plugin accepts, in days. */
export const API_KEY_MAX_EXPIRY_DAYS = 365;

const DAY_SECONDS = 24 * 60 * 60;

/** The expiry choices the create form offers. `null` never expires. */
export const API_KEY_EXPIRY_OPTIONS = [
  { value: "30", label: "30 days", seconds: 30 * DAY_SECONDS },
  { value: "90", label: "90 days", seconds: 90 * DAY_SECONDS },
  { value: "365", label: "1 year", seconds: 365 * DAY_SECONDS },
  { value: "never", label: "Never", seconds: null },
] as const;

export type ApiKeyExpiryValue =
  (typeof API_KEY_EXPIRY_OPTIONS)[number]["value"];

/** The expiry the form selects first. */
export const DEFAULT_API_KEY_EXPIRY: ApiKeyExpiryValue = "90";

/** The error code for a name that breaks the rules. */
export const INVALID_API_KEY_NAME = "INVALID_API_KEY_NAME";

/** A message for a name that breaks the rules, or `undefined` when it is fine. */
export function validateApiKeyName(name: string): string | undefined {
  const trimmed = name.trim();
  if (!trimmed) return "Give the key a name.";
  if (trimmed.length > API_KEY_NAME_MAX_LENGTH) {
    return `Use at most ${API_KEY_NAME_MAX_LENGTH} characters.`;
  }
  return undefined;
}

/**
 * The `expiresIn` (seconds) for a form value, `null` for "never", or
 * `undefined` for a value the form does not offer.
 */
export function apiKeyExpiresIn(value: string): number | null | undefined {
  const option = API_KEY_EXPIRY_OPTIONS.find((o) => o.value === value);
  return option ? option.seconds : undefined;
}

/** An API key as the settings page gets it: never the key itself. */
export type ApiKeySummary = {
  id: string;
  name: string | null;
  start: string | null;
  createdAt: Date;
  lastRequest: Date | null;
  expiresAt: Date | null;
};

/** One row of the key list. */
export type ApiKeyRow = {
  id: string;
  name: string;
  /** "gth_abcd…", or "Hidden" when the start was not stored. */
  start: string;
  createdAt: string;
  lastUsed: string;
  expires: string;
  expired: boolean;
};

const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
});

function formatDate(date: Date): string {
  return dateFormat.format(date);
}

/** The rows for the key list, newest first. */
export function toApiKeyRows(
  keys: readonly ApiKeySummary[],
  now: Date = new Date(),
): ApiKeyRow[] {
  return [...keys]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map((key) => {
      const expired = key.expiresAt !== null && key.expiresAt <= now;
      return {
        id: key.id,
        name: key.name?.trim() || "Unnamed key",
        start: key.start ? `${key.start}…` : "Hidden",
        createdAt: formatDate(key.createdAt),
        lastUsed: key.lastRequest ? formatDate(key.lastRequest) : "Never",
        expires: key.expiresAt
          ? `${expired ? "Expired" : "Expires"} ${formatDate(key.expiresAt)}`
          : "Never expires",
        expired,
      };
    });
}
