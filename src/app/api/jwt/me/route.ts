import { withAccessToken } from "@/lib/access-token-session";

/**
 * `GET /api/jwt/me`: the example API route for access tokens. Get a token
 * from `/api/auth/token` while signed in and send it as
 * `Authorization: Bearer <token>`; it answers with the token's user, and
 * without a valid token 401 (see `withAccessToken()` in
 * `access-token-session.ts`).
 *
 * ```sh
 * curl -H "Authorization: Bearer eyJ..." https://your-app.example.com/api/jwt/me
 * ```
 */
export const GET = withAccessToken(async (user) =>
  Response.json(
    { id: user.id, name: user.name, email: user.email },
    { headers: { "Cache-Control": "no-store" } },
  ),
);
