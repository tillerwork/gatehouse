import type { apiKey } from "@better-auth/api-key";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import {
  API_KEY_HEADER,
  API_KEY_MAX_EXPIRY_DAYS,
  API_KEY_NAME_MAX_LENGTH,
  API_KEY_PREFIX,
  API_KEY_RANDOM_LENGTH,
  API_KEY_RATE_LIMIT,
  API_KEY_START_LENGTH,
  INVALID_API_KEY_NAME,
  validateApiKeyName,
} from "@/lib/api-keys";

type ApiKeyOptions = NonNullable<Parameters<typeof apiKey>[0]>;

/** Better Auth's paths that take a key name, relative to `/api/auth`. */
export const API_KEY_CREATE_PATH = "/api-key/create";
export const API_KEY_UPDATE_PATH = "/api-key/update";

/**
 * The options for Better Auth's API key plugin (`@better-auth/api-key`):
 *
 * - Keys belong to users (`references` is the default, `user`), are
 *   `API_KEY_PREFIX` plus `API_KEY_RANDOM_LENGTH` letters, and are stored
 *   hashed (`disableKeyHashing` stays off). Only the first
 *   `API_KEY_START_LENGTH` characters are kept in clear, for the list.
 * - A name is required (1 to `API_KEY_NAME_MAX_LENGTH` characters;
 *   `apiKeyGuardPlugin` also trims it); metadata is off.
 * - Expiry is optional, at most `API_KEY_MAX_EXPIRY_DAYS` days.
 * - `enableSessionForAPIKeys` is off: a key is checked only by the routes
 *   that ask for one (`withApiKey()` in `api-key-session.ts`) and never
 *   stands in for a session on the auth API.
 * - Each key has its own rate limit (`API_KEY_RATE_LIMIT`), counted in the
 *   database.
 */
export function apiKeyPluginOptions(): ApiKeyOptions {
  return {
    apiKeyHeaders: API_KEY_HEADER,
    defaultPrefix: API_KEY_PREFIX,
    defaultKeyLength: API_KEY_RANDOM_LENGTH,
    disableKeyHashing: false,
    requireName: true,
    minimumNameLength: 1,
    maximumNameLength: API_KEY_NAME_MAX_LENGTH,
    enableMetadata: false,
    enableSessionForAPIKeys: false,
    storage: "database",
    startingCharactersConfig: {
      shouldStore: true,
      charactersLength: API_KEY_START_LENGTH,
    },
    keyExpiration: {
      defaultExpiresIn: null,
      disableCustomExpiresTime: false,
      minExpiresIn: 1,
      maxExpiresIn: API_KEY_MAX_EXPIRY_DAYS,
    },
    rateLimit: {
      enabled: true,
      timeWindow: API_KEY_RATE_LIMIT.timeWindowMs,
      maxRequests: API_KEY_RATE_LIMIT.maxRequests,
    },
  };
}

function refuse(code: string, message: string): never {
  throw new APIError("BAD_REQUEST", { code, message });
}

/**
 * A Better Auth `before` hook for `/api-key/create` and `/api-key/update`:
 * holds the key name to the rules in `api-keys.ts` (400
 * `INVALID_API_KEY_NAME` with the reason) and saves it trimmed, and refuses
 * a custom `prefix` (400 `INVALID_API_KEY_PREFIX`), so every key starts with
 * `API_KEY_PREFIX` and secret scanners can find a leaked one.
 */
export const enforceApiKeyRules = createAuthMiddleware(async (ctx) => {
  const body = ctx.body as Record<string, unknown> | undefined;
  if (!body || typeof body !== "object" || Array.isArray(body)) return;

  if (body.prefix !== undefined) {
    refuse("INVALID_API_KEY_PREFIX", "Keys always use the app's prefix.");
  }

  const creating = ctx.path === API_KEY_CREATE_PATH;
  if (body.name === undefined && !creating) return;
  if (typeof body.name !== "string") {
    refuse(INVALID_API_KEY_NAME, "Give the key a name.");
  }
  const problem = validateApiKeyName(body.name);
  if (problem) refuse(INVALID_API_KEY_NAME, problem);
  return { context: { body: { ...body, name: body.name.trim() } } };
});

/** Better Auth's model name for the keys table (`apikey` in Postgres). */
export const API_KEY_MODEL = "apikey";

/**
 * A small app plugin for API keys. `createAuth` in `auth.ts` installs it.
 *
 * - Its `before` hook adds `enforceApiKeyRules` to the API key plugin's
 *   create and update endpoints.
 * - When a user is deleted, it deletes their keys too. The `apikey` table
 *   has no foreign key to `user` (a key may belong to an organization in
 *   other setups), so nothing else would remove them.
 */
export function apiKeyGuardPlugin() {
  return {
    id: "gatehouse-api-key-guard",
    init() {
      return {
        options: {
          databaseHooks: {
            user: {
              delete: {
                async after(user, ctx) {
                  if (!ctx) return;
                  await ctx.context.adapter.deleteMany({
                    model: API_KEY_MODEL,
                    where: [{ field: "referenceId", value: user.id }],
                  });
                },
              },
            },
          },
        },
      };
    },
    hooks: {
      before: [
        {
          matcher: (ctx) =>
            ctx.path === API_KEY_CREATE_PATH ||
            ctx.path === API_KEY_UPDATE_PATH,
          handler: enforceApiKeyRules,
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
