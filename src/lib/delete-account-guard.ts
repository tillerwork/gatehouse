import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { PASSWORD_REQUIRED_TO_DELETE_ACCOUNT } from "@/lib/delete-account";

/** Better Auth's account deletion endpoint, relative to `/api/auth`. */
export const DELETE_USER_PATH = "/delete-user";

/**
 * A Better Auth `before` hook: a user who has a password must send it to
 * `/delete-user`. Better Auth checks the password when one is sent, but
 * without one it settles for a fresh session, which would let anyone at an
 * unlocked, recently signed-in browser delete the account. Users with only
 * GitHub or Google sign-in have no password, so for them the fresh-session
 * check stays the re-authentication.
 *
 * Signed-out requests pass through: the endpoint answers 401 itself.
 */
export const requirePasswordToDeleteAccount = createAuthMiddleware(
  async (ctx) => {
    if (ctx.path !== DELETE_USER_PATH) return;

    const password = (ctx.body as { password?: unknown } | undefined)?.password;
    if (typeof password === "string" && password !== "") return;

    const session = await getSessionFromCtx(ctx);
    if (!session) return;

    const credential = await ctx.context.internalAdapter.findCredentialAccount(
      session.user.id,
    );
    if (credential?.password) {
      throw new APIError("BAD_REQUEST", {
        code: PASSWORD_REQUIRED_TO_DELETE_ACCOUNT,
        message: "Your password is required to delete your account.",
      });
    }
  },
);
