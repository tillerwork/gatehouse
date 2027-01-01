import type { DeviceAuthorizationPluginOptions } from "better-auth/plugins";
import {
  DEVICE_CODE_TTL_SECONDS,
  DEVICE_POLL_INTERVAL_SECONDS,
  DEVICE_USER_CODE_LENGTH,
  DEVICE_VERIFICATION_PATH,
  isAllowedDeviceClient,
} from "@/lib/device-authorization";

/**
 * The options for Better Auth's `deviceAuthorization` plugin (schema from
 * the Better Auth CLI, migration `0011_device_codes`). The flow is described
 * in `device-authorization.ts`.
 *
 * - Codes last `DEVICE_CODE_TTL_SECONDS` (10 minutes, not the plugin's 30)
 *   and tools must wait `DEVICE_POLL_INTERVAL_SECONDS` between polls; a
 *   faster poll gets `slow_down`.
 * - `validateClient` accepts only the ids in `DEVICE_CLIENTS`, on both
 *   `/device/code` and `/device/token` (`invalid_client` otherwise). Without
 *   it the plugin would accept any id.
 * - `verificationUri` is the app's `/device` page, resolved against the
 *   origin of `BETTER_AUTH_URL` in the answer to `/device/code`.
 *
 * The session the token endpoint creates goes through the same database
 * hooks as any other, so the `admin` plugin refuses it for a banned user
 * (403 `BANNED_USER`) even when the code was approved before the ban.
 */
export function deviceAuthorizationPluginOptions() {
  return {
    expiresIn: `${DEVICE_CODE_TTL_SECONDS}s`,
    interval: `${DEVICE_POLL_INTERVAL_SECONDS}s`,
    userCodeLength: DEVICE_USER_CODE_LENGTH,
    verificationUri: DEVICE_VERIFICATION_PATH,
    validateClient: (clientId: string) => isAllowedDeviceClient(clientId),
  } satisfies DeviceAuthorizationPluginOptions;
}
