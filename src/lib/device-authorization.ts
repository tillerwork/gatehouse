import {
  errorMessageFor,
  type AuthClientError,
  type ErrorMessageTable,
} from "@/lib/auth-validation";

/**
 * Device authorization (RFC 8628): a command-line tool or another device
 * without a browser asks for a code, the user approves it on `/device` in
 * the app, and the tool gets a session. Pure, shared by client and server;
 * `device-authorization-plugin.ts` passes Better Auth's
 * `deviceAuthorization` plugin these values.
 *
 * The flow:
 *
 * 1. The tool POSTs `/api/auth/device/code` with its `client_id` and gets a
 *    `device_code` (secret, kept by the tool), a `user_code` (shown to the
 *    user), the verification URL and the polling interval.
 * 2. The user opens `/device` (or `verification_uri_complete`, which has
 *    the code filled in), signs in if needed, enters the code and sees
 *    which client asked. Looking the code up claims it for that user
 *    (`GET /device`), so only they can approve or deny it.
 * 3. The tool POSTs `/api/auth/device/token` every `interval` seconds until
 *    it gets `access_token` (a session token for the user), or an error
 *    that ends the flow (`access_denied`, `expired_token`, `invalid_grant`).
 *    Polling faster than the interval gets `slow_down`.
 *
 * A code works once: the token endpoint consumes it when it hands out the
 * session, and a denied or expired code is deleted when it is polled.
 */

/** How long a device code and its user code stay valid: 10 minutes. */
export const DEVICE_CODE_TTL_SECONDS = 10 * 60;

/** The least time, in seconds, a tool must wait between two polls. */
export const DEVICE_POLL_INTERVAL_SECONDS = 5;

/** The app page where users enter and approve a code. */
export const DEVICE_VERIFICATION_PATH = "/device";

/** The grant type a tool sends to `/device/token`. */
export const DEVICE_CODE_GRANT_TYPE =
  "urn:ietf:params:oauth:grant-type:device_code";

/** Characters in a user code (Better Auth's default length). */
export const DEVICE_USER_CODE_LENGTH = 8;

/**
 * Better Auth's user code alphabet: capital letters and digits without
 * 0, O, 1 and I, which are easy to mix up when typed from a terminal.
 */
const USER_CODE_ALPHABET = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]+$/;

/**
 * The clients allowed to ask for a device code, by `client_id`, with the
 * name the approval page shows. Any other id gets `invalid_client` from
 * `/device/code` and `/device/token`. Add your own tools here.
 */
export const DEVICE_CLIENTS = {
  "gatehouse-cli": "Gatehouse CLI",
} as const satisfies Record<string, string>;

export type DeviceClientId = keyof typeof DEVICE_CLIENTS;

/** True only for a `client_id` listed in `DEVICE_CLIENTS`. */
export function isAllowedDeviceClient(
  clientId: string | null | undefined,
): clientId is DeviceClientId {
  return (
    typeof clientId === "string" && Object.hasOwn(DEVICE_CLIENTS, clientId)
  );
}

/**
 * The name to show for a client id. An id that is not listed (which Better
 * Auth would not have accepted) is shown as "Unknown client", never as the
 * raw id, so a request cannot put its own text on the page.
 */
export function deviceClientName(clientId: string | null | undefined): string {
  return isAllowedDeviceClient(clientId)
    ? DEVICE_CLIENTS[clientId]
    : "Unknown client";
}

/**
 * The code as the user typed it, upper case and without spaces or dashes
 * (`abcd-efgh` becomes `ABCDEFGH`). Better Auth does the same when it looks
 * a code up.
 */
export function normalizeUserCode(input: string): string {
  return input.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

/** Shows a user code in two groups of four (`ABCD-EFGH`), easier to read. */
export function formatUserCode(code: string): string {
  const normalized = normalizeUserCode(code);
  if (normalized.length !== DEVICE_USER_CODE_LENGTH) return normalized;
  return `${normalized.slice(0, 4)}-${normalized.slice(4)}`;
}

/** The message for a code that cannot be right, or `null` when it may be. */
export function validateUserCode(input: string): string | null {
  const code = normalizeUserCode(input);
  if (!code) return "Enter the code shown on your device.";
  if (
    code.length !== DEVICE_USER_CODE_LENGTH ||
    !USER_CODE_ALPHABET.test(code)
  ) {
    return `The code has ${DEVICE_USER_CODE_LENGTH} letters and digits, like ABCD-EFGH.`;
  }
  return null;
}

/** `/device?user_code=<code>`, the page with the code filled in. */
export function devicePagePath(userCode?: string | null): string {
  const code = userCode ? normalizeUserCode(userCode) : "";
  if (!code) return DEVICE_VERIFICATION_PATH;
  return `${DEVICE_VERIFICATION_PATH}?${new URLSearchParams({ user_code: code })}`;
}

/** What `GET /device` says about a code the signed-in user looked up. */
export type DeviceRequestStatus = "pending" | "approved" | "denied";

/**
 * A Better Auth device error. The plugin answers with RFC 8628 fields
 * (`error`, `error_description`) rather than `code`, so both are read.
 */
export type DeviceClientError = AuthClientError & {
  error?: string;
  error_description?: string;
};

/**
 * The code to look the error up by: the `error_description` for the
 * reasons that share `invalid_request`, otherwise `error` or `code`.
 */
function deviceErrorCode(error: DeviceClientError | null | undefined): string {
  const description = error?.error_description ?? error?.message ?? "";
  if (error?.error === "invalid_request") {
    if (/already processed/i.test(description)) return "ALREADY_PROCESSED";
    if (/invalid user code/i.test(description)) return "INVALID_USER_CODE";
  }
  return error?.error ?? error?.code ?? "";
}

const DEVICE_ERROR_MESSAGES: ErrorMessageTable = {
  codes: {
    INVALID_USER_CODE:
      "That code is not valid. Check the code on your device and try again.",
    expired_token:
      "That code has expired. Start the sign-in again on your device to get a new one.",
    ALREADY_PROCESSED:
      "That code was already approved or denied. Start the sign-in again on your device if you need a new one.",
    access_denied:
      "That code belongs to another account. Sign in with the account that should approve it.",
  },
  sessionEnded: "Your session has ended. Sign in again to approve the device.",
};

/** Turns an error from `authClient.device*` into a message for the page. */
export function deviceErrorMessage(
  error: DeviceClientError | null | undefined,
): string {
  const code = deviceErrorCode(error);
  return errorMessageFor(
    error ? { ...error, code } : error,
    DEVICE_ERROR_MESSAGES,
  );
}
