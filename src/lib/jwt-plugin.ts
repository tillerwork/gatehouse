import type { JwtOptions } from "better-auth/plugins";
import {
  ACCESS_TOKEN_ALGORITHM,
  ACCESS_TOKEN_TTL_SECONDS,
  JWKS_PATH,
  accessTokenAudience,
  accessTokenClaims,
  accessTokenIssuer,
} from "@/lib/access-tokens";

/**
 * The options for Better Auth's `jwt` plugin (schema from the Better Auth
 * CLI, migration `0010_jwks`):
 *
 * - Keys are Ed25519 (`ACCESS_TOKEN_ALGORITHM`), made on first use and kept
 *   in the `jwks` table with the private key encrypted with
 *   `BETTER_AUTH_SECRET` (`disablePrivateKeyEncryption` stays off). Only
 *   the public keys are served, at `JWKS_PATH`.
 * - Issuer and audience are the origin of `BETTER_AUTH_URL`, and tokens last
 *   `ACCESS_TOKEN_TTL_SECONDS`.
 * - The payload holds only the user's name and email (`accessTokenClaims`);
 *   the subject is the user id.
 * - Tokens come only from `/token`: `disableSettingJwtHeader` stops Better
 *   Auth from adding a fresh token (`set-auth-jwt`) to every `/get-session`
 *   answer, so the app does not hand out tokens nobody asked for.
 */
export function jwtPluginOptions({ baseURL }: { baseURL: string }) {
  return {
    jwks: {
      keyPairConfig: { alg: ACCESS_TOKEN_ALGORITHM, crv: "Ed25519" },
      disablePrivateKeyEncryption: false,
      jwksPath: JWKS_PATH,
    },
    jwt: {
      issuer: accessTokenIssuer(baseURL),
      audience: accessTokenAudience(baseURL),
      expirationTime: `${ACCESS_TOKEN_TTL_SECONDS}s`,
      definePayload: ({ user }) => accessTokenClaims(user),
    },
    disableSettingJwtHeader: true,
  } satisfies JwtOptions;
}
