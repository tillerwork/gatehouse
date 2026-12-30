import { passwordPolicy } from "@/lib/password-policy";

/**
 * Shared pieces of the breached-password check. Pure and free of server-only
 * imports, so the plugin, the forms and the tests all use them.
 *
 * The check:
 * 1. Every new password (sign-up, password reset, password change) is looked
 *    up in Have I Been Pwned's Pwned Passwords list with Better Auth's
 *    `isPasswordCompromised`. It uses the k-anonymity range API: only the
 *    first 5 characters of the password's SHA-1 hash leave the server, and
 *    the match against the returned suffixes happens here.
 * 2. A password found in the list is refused with 400
 *    `PASSWORD_COMPROMISED` and `PASSWORD_COMPROMISED_MESSAGE`; nothing is
 *    saved. The message never repeats the password.
 * 3. When the service cannot answer (an error status, a network failure, or
 *    no answer within `BREACH_CHECK_TIMEOUT_MS`), the check fails open: the
 *    password is accepted and one line is logged with the reason, never the
 *    password or its hash. An outage at a third party should not stop people
 *    from signing up or resetting a forgotten password; the length rules in
 *    `password-policy.ts` still apply.
 *
 * `BREACHED_PASSWORD_CHECK=false` turns the check off. Only the unit tests
 * and the end-to-end test do that, so they never call the network.
 */

/** Error code Better Auth's own Have I Been Pwned plugin uses; kept the same. */
export const PASSWORD_COMPROMISED = "PASSWORD_COMPROMISED";

export const PASSWORD_COMPROMISED_MESSAGE =
  "This password has appeared in a known data breach, so it is easy to guess. Choose a different password.";

/** How long to wait for Have I Been Pwned before accepting the password. */
export const BREACH_CHECK_TIMEOUT_MS = 3_000;

/**
 * The Better Auth endpoints that set a new password, and the body field that
 * holds it. Admin endpoints that set passwords (`/admin/create-user`,
 * `/admin/set-user-password`) are not here because no app role may call
 * them (see `admin.ts`); add them if a role ever gets that permission.
 */
export const NEW_PASSWORD_FIELDS = {
  "/sign-up/email": "password",
  "/reset-password": "newPassword",
  "/change-password": "newPassword",
} as const satisfies Record<string, string>;

export type BreachCheckedPath = keyof typeof NEW_PASSWORD_FIELDS;

export function isBreachCheckedPath(
  path: string | undefined,
): path is BreachCheckedPath {
  return path !== undefined && Object.hasOwn(NEW_PASSWORD_FIELDS, path);
}

/**
 * The new password in a request body, or `undefined` when there is nothing
 * worth looking up: no body, a missing or non-string value, or a length
 * outside `passwordPolicy`, which Better Auth refuses on its own without a
 * call to the outside service.
 */
export function newPasswordFrom(
  path: BreachCheckedPath,
  body: unknown,
): string | undefined {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return undefined;
  }
  const value = (body as Record<string, unknown>)[NEW_PASSWORD_FIELDS[path]];
  if (typeof value !== "string") return undefined;
  if (
    value.length < passwordPolicy.minLength ||
    value.length > passwordPolicy.maxLength
  ) {
    return undefined;
  }
  return value;
}
