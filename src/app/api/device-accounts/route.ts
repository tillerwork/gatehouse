import { listDeviceAccounts, withSession } from "@/lib/session";

/**
 * `GET /api/device-accounts`: the accounts this browser is signed in to, for
 * the user menu (`DeviceAccount` rows: session id, name, email, avatar and
 * whether it is the current one; never a session token). 401 when signed
 * out. Marked `no-store` so no cache keeps one person's accounts.
 */
export const GET = withSession(async () =>
  Response.json(
    { accounts: await listDeviceAccounts() },
    { headers: { "Cache-Control": "no-store" } },
  ),
);
