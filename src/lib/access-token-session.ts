import "server-only";
import { bearerTokenFrom } from "@/lib/access-tokens";
import { auth } from "@/lib/auth";
import { isBanned } from "@/lib/magic-link-plugin";

/**
 * Server helpers for access tokens (JWTs from `/api/auth/token`), next to
 * `session.ts`: API routes check the `Authorization: Bearer` header with
 * `withAccessToken()`. The rules (lifetime, issuer, audience, claims) are
 * in `access-tokens.ts`.
 */

/** The user a token was issued to, as API routes get it. */
export type AccessTokenUser = {
  id: string;
  name: string;
  email: string;
};

/**
 * Checks an access token and returns its user, or `null`. Better Auth's
 * `verifyJWT` refuses a token that is malformed, has no `kid` or one not in
 * the `jwks` table, has a bad signature (a changed payload, another key),
 * has expired, or has the wrong issuer or audience. On top of that the
 * token must carry an expiry, and its user must still exist and not be
 * banned, so a ban takes effect here at once rather than when the token
 * runs out.
 */
export async function verifyAccessToken(
  token: string,
): Promise<AccessTokenUser | null> {
  const { payload } = await auth.api.verifyJWT({ body: { token } });
  if (!payload || typeof payload.sub !== "string") return null;
  if (typeof payload.exp !== "number") return null;

  const context = await auth.$context;
  const user = (await context.internalAdapter.findUserById(payload.sub)) as
    | (AccessTokenUser & { banned?: boolean | null; banExpires?: Date | null })
    | null;
  if (!user || isBanned(user)) return null;

  return { id: user.id, name: user.name, email: user.email };
}

/**
 * The answer for a request without a valid token: 401 with
 * `WWW-Authenticate: Bearer`, as RFC 6750 asks, and never cached.
 */
export function invalidTokenResponse(): Response {
  return Response.json(
    { error: "Unauthorized" },
    {
      status: 401,
      headers: {
        "Cache-Control": "no-store",
        "WWW-Authenticate": 'Bearer error="invalid_token"',
      },
    },
  );
}

/**
 * For route handlers called with an access token: wraps a handler so it
 * runs only with a valid token in `Authorization: Bearer <token>`, and gets
 * the token's user as its first argument. Without one the request gets
 * `invalidTokenResponse()` (401) and the handler never runs. A session
 * cookie is not enough.
 *
 * ```ts
 * export const GET = withAccessToken(async (user, request: Request) =>
 *   Response.json({ id: user.id }),
 * );
 * ```
 */
export function withAccessToken<Args extends unknown[]>(
  handler: (
    user: AccessTokenUser,
    request: Request,
    ...args: Args
  ) => Response | Promise<Response>,
): (request: Request, ...args: Args) => Promise<Response> {
  return async (request, ...args) => {
    const token = bearerTokenFrom(request.headers.get("authorization"));
    if (!token) return invalidTokenResponse();
    const user = await verifyAccessToken(token);
    if (!user) return invalidTokenResponse();
    return handler(user, request, ...args);
  };
}
