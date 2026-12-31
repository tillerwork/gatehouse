import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { API_KEY_HEADER, type ApiKeySummary } from "@/lib/api-keys";
import { auth } from "@/lib/auth";
import { isBanned } from "@/lib/magic-link-plugin";
import { getSession, unauthorizedResponse } from "@/lib/session";

/**
 * Server helpers for API keys, next to `session.ts`: the settings page lists
 * keys with `listApiKeys()`, and API routes check the `x-api-key` header
 * with `withApiKey()`. The key itself never leaves Better Auth's create
 * answer; nothing here returns it.
 */

function toDate(value: Date | string | null | undefined): Date | null {
  return value ? new Date(value) : null;
}

/**
 * The signed-in user's API keys, or `[]` when nobody is signed in. Better
 * Auth looks them up for the session's own user (`listApiKeys`), so a
 * request can never list someone else's keys, and its answer never holds
 * the key or its hash.
 *
 * Wrapped in React `cache` like `getSession`. Protected pages still call
 * `requireSession()` first; this does not redirect.
 */
export const listApiKeys = cache(async (): Promise<ApiKeySummary[]> => {
  const session = await getSession();
  if (!session) return [];
  const { apiKeys } = await auth.api.listApiKeys({ headers: await headers() });
  return apiKeys.map((key) => ({
    id: key.id,
    name: key.name ?? null,
    start: key.start ?? null,
    createdAt: new Date(key.createdAt),
    lastRequest: toDate(key.lastRequest),
    expiresAt: toDate(key.expiresAt),
  }));
});

/** The user an API key belongs to, as API routes get it. */
export type ApiKeyUser = {
  id: string;
  name: string;
  email: string;
};

export type ApiKeyCheck =
  | { status: "ok"; user: ApiKeyUser; keyId: string }
  | { status: "unauthorized" }
  | { status: "rate-limited"; retryAfterSeconds: number | null };

/**
 * Checks the `x-api-key` header of a request. Better Auth's
 * `verifyApiKey` finds the key by its hash and refuses a missing, unknown,
 * disabled or expired one (and deletes an expired one); it also counts the
 * request against the key's own rate limit. The key's user must still
 * exist and must not be banned.
 */
export async function checkApiKey(request: Request): Promise<ApiKeyCheck> {
  const key = request.headers.get(API_KEY_HEADER)?.trim();
  if (!key) return { status: "unauthorized" };

  const result = await auth.api.verifyApiKey({ body: { key } });
  if (!result.valid || !result.key) {
    if (result.error?.code === "RATE_LIMITED") {
      const details = (result.error as { details?: { tryAgainIn?: unknown } })
        .details;
      const tryAgainIn =
        typeof details?.tryAgainIn === "number" ? details.tryAgainIn : null;
      return {
        status: "rate-limited",
        retryAfterSeconds:
          tryAgainIn === null
            ? null
            : Math.max(1, Math.ceil(tryAgainIn / 1000)),
      };
    }
    return { status: "unauthorized" };
  }

  const context = await auth.$context;
  const user = (await context.internalAdapter.findUserById(
    result.key.referenceId,
  )) as
    (ApiKeyUser & { banned?: boolean | null; banExpires?: Date | null }) | null;
  if (!user || isBanned(user)) return { status: "unauthorized" };

  return {
    status: "ok",
    user: { id: user.id, name: user.name, email: user.email },
    keyId: result.key.id,
  };
}

/** The answer for a key over its rate limit. */
export function rateLimitedResponse(
  retryAfterSeconds: number | null,
): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (retryAfterSeconds !== null)
    headers["Retry-After"] = String(retryAfterSeconds);
  return Response.json(
    { error: "Too many requests" },
    { status: 429, headers },
  );
}

/**
 * For route handlers called with an API key: wraps a handler so it runs
 * only with a valid key in the `x-api-key` header, and gets the key's user
 * as its first argument. Without a valid key the request gets
 * `unauthorizedResponse()` (401), over the key's limit 429 with
 * `Retry-After`; the handler never runs. A session cookie is not enough.
 *
 * ```ts
 * export const GET = withApiKey(async (user, request: Request) =>
 *   Response.json({ id: user.id }),
 * );
 * ```
 */
export function withApiKey<Args extends unknown[]>(
  handler: (
    user: ApiKeyUser,
    request: Request,
    ...args: Args
  ) => Response | Promise<Response>,
): (request: Request, ...args: Args) => Promise<Response> {
  return async (request, ...args) => {
    const check = await checkApiKey(request);
    if (check.status === "unauthorized") return unauthorizedResponse();
    if (check.status === "rate-limited") {
      return rateLimitedResponse(check.retryAfterSeconds);
    }
    return handler(check.user, request, ...args);
  };
}
