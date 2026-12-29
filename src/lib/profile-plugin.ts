import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import {
  INVALID_AVATAR_URL,
  INVALID_PROFILE_NAME,
  validateAvatarUrl,
  validateProfileName,
} from "@/lib/profile";

/** Better Auth's endpoint for changing the signed-in user's name and image. */
export const UPDATE_USER_PATH = "/update-user";

function refuse(code: string, message: string): never {
  throw new APIError("BAD_REQUEST", { code, message });
}

/**
 * A Better Auth `before` hook for `/update-user`: holds the name and avatar
 * URL to the rules in `profile.ts`, whoever sends the request. Better Auth
 * alone accepts any string for both. Only the fields the request sets are
 * checked, and valid values are saved trimmed. `null` removes the avatar
 * (the form sends that); an empty string also means no avatar, as
 * `avatarUrl()` in `user-display.ts` shows initials for it.
 *
 * It runs before Better Auth's own session check, so a signed-out request
 * with valid values still gets 401 from the endpoint, and nothing is saved
 * for an invalid one.
 */
export const enforceProfileRules = createAuthMiddleware(async (ctx) => {
  const body = ctx.body as Record<string, unknown> | undefined;
  if (!body || typeof body !== "object" || Array.isArray(body)) return;

  const update: Record<string, unknown> = {};

  if (body.name !== undefined) {
    if (typeof body.name !== "string") {
      refuse(INVALID_PROFILE_NAME, "Enter your name.");
    }
    const problem = validateProfileName(body.name);
    if (problem) refuse(INVALID_PROFILE_NAME, problem);
    update.name = body.name.trim();
  }

  if (body.image !== undefined && body.image !== null) {
    if (typeof body.image !== "string") {
      refuse(INVALID_AVATAR_URL, "Use a link that starts with https://.");
    }
    const problem = validateAvatarUrl(body.image);
    if (problem) refuse(INVALID_AVATAR_URL, problem);
    update.image = body.image.trim();
  }

  if (Object.keys(update).length === 0) return;
  return { context: { body: { ...body, ...update } } };
});

/**
 * A small app plugin that adds `enforceProfileRules` to Better Auth's
 * `/update-user` endpoint. `createAuth` in `auth.ts` installs it.
 */
export function profilePlugin() {
  return {
    id: "gatehouse-profile",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === UPDATE_USER_PATH,
          handler: enforceProfileRules,
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
