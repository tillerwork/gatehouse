/**
 * Access tokens (JWTs) for API clients and other services, in one place
 * (pure, shared by client and server).
 *
 * A signed-in user asks Better Auth's `jwt` plugin for a short-lived token at
 * `/api/auth/token` and sends it as `Authorization: Bearer <token>`. Other
 * services check it against the public keys at `/api/auth/jwks`; this app's
 * own routes check it with `withAccessToken()` in `access-token-session.ts`.
 * A token is not a session: it never signs anyone in to the auth API.
 */

/**
 * How long a token is valid, in seconds (15 minutes). Kept short because a
 * token cannot be taken back once issued: signing out or a ban stops new
 * tokens, and old ones run out within this time.
 */
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

/** Better Auth's endpoint that issues a token, relative to `/api/auth`. */
export const ACCESS_TOKEN_PATH = "/token";

/** Better Auth's endpoint that serves the public keys, relative to `/api/auth`. */
export const JWKS_PATH = "/jwks";

/** The signing algorithm: Ed25519 keys (Better Auth's default, pinned). */
export const ACCESS_TOKEN_ALGORITHM = "EdDSA";

/**
 * The longest `Authorization` value `bearerTokenFrom()` reads. Real tokens
 * are a few hundred characters; anything far longer is refused unread.
 */
export const MAX_BEARER_TOKEN_LENGTH = 4096;

/**
 * The `iss` claim: the origin of `BETTER_AUTH_URL`, such as
 * `https://app.example.com`.
 */
export function accessTokenIssuer(baseURL: string): string {
  return new URL(baseURL).origin;
}

/**
 * The `aud` claim: also the origin of `BETTER_AUTH_URL`, so a token from
 * another app that shares a key cannot be replayed here.
 */
export function accessTokenAudience(baseURL: string): string {
  return new URL(baseURL).origin;
}

/** The claims a token carries besides `sub` (the user id), `iat`, `exp`, `iss` and `aud`. */
export type AccessTokenClaims = {
  name: string;
  email: string;
};

/**
 * What goes into a token: only the user's name and email (the id is `sub`).
 * Better Auth would put the whole user row in by default, including the
 * role, ban and two-factor fields, which other services do not need.
 */
export function accessTokenClaims(user: {
  name: string;
  email: string;
}): AccessTokenClaims {
  return { name: user.name, email: user.email };
}

/**
 * The token in an `Authorization: Bearer <token>` header value, or `null`
 * for a missing header, another scheme, an empty token or one longer than
 * `MAX_BEARER_TOKEN_LENGTH`.
 */
export function bearerTokenFrom(authorization: string | null): string | null {
  if (!authorization || authorization.length > MAX_BEARER_TOKEN_LENGTH) {
    return null;
  }
  const match = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(authorization.trim());
  return match ? match[1] : null;
}
