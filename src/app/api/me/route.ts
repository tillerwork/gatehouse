import { withApiKey } from "@/lib/api-key-session";

/**
 * `GET /api/me`: the example API route for API keys. Send a key from
 * `/settings/api-keys` in the `x-api-key` header and it answers with the
 * key's user; without a valid key it answers 401, over the key's limit 429
 * (see `withApiKey()` in `api-key-session.ts`).
 *
 * ```sh
 * curl -H "x-api-key: gth_..." https://your-app.example.com/api/me
 * ```
 */
export const GET = withApiKey(async (user) =>
  Response.json(
    { id: user.id, name: user.name, email: user.email },
    { headers: { "Cache-Control": "no-store" } },
  ),
);
