import { authErrorMessage, errorMessageFor } from "@/lib/auth-validation";

/**
 * Shared pieces of account deletion. Pure and free of server-only imports,
 * so the settings danger zone and the auth server both use them.
 *
 * The flow:
 * 1. In the danger zone on `/settings` the user types their email address to
 *    confirm, and (when the account has one) their password. The delete
 *    button stays off until the typed email matches the account's.
 * 2. The form calls Better Auth's `/delete-user` over HTTP (so the rate
 *    limit in `rate-limit.ts` applies). Better Auth re-authenticates:
 *    - an account with a password must send it, and it must be right. Better
 *      Auth alone would also accept a fresh session without the password;
 *      `requirePasswordToDeleteAccount` in `delete-account-guard.ts` refuses
 *      that with `PASSWORD_REQUIRED_TO_DELETE_ACCOUNT`.
 *    - an account with only GitHub or Google sign-in has no password, so its
 *      session must be fresh: made less than `SESSION_FRESH_AGE_SECONDS` (one
 *      day) ago. Older sessions get `SESSION_EXPIRED` and must sign in again.
 * 3. Better Auth deletes the user row; the database removes the user's
 *    sessions, linked accounts and two-factor data with it (`ON DELETE
 *    CASCADE`), and Better Auth deletes the sessions and the session cookie
 *    as well, so every device is signed out at once.
 *
 * The typed email is a guard against a slip, not a security check: the
 * password or fresh session is what Better Auth enforces.
 */

/** Where the browser goes once the account is gone. */
export const ACCOUNT_DELETED_PATH = "/";

/** The error code for a delete request that skipped a required password. */
export const PASSWORD_REQUIRED_TO_DELETE_ACCOUNT =
  "PASSWORD_REQUIRED_TO_DELETE_ACCOUNT";

/**
 * Whether `typed` is the account's email address. Case and surrounding
 * spaces are ignored, as email addresses are case-insensitive in practice.
 */
export function emailConfirmationMatches(typed: string, email: string) {
  const confirmation = typed.trim().toLowerCase();
  return confirmation !== "" && confirmation === email.trim().toLowerCase();
}

type DeleteAccountError = {
  code?: string | null;
  message?: string | null;
  status?: number;
};

const messages: Record<string, string> = {
  [PASSWORD_REQUIRED_TO_DELETE_ACCOUNT]:
    "Enter your password to delete your account.",
  INVALID_PASSWORD: "That password is not right.",
  SESSION_EXPIRED:
    "For your security, sign out and sign in again before deleting your account.",
  CREDENTIAL_ACCOUNT_NOT_FOUND:
    "Your account has no password. Leave the password empty.",
};

/** What the danger zone shows for a failed `/delete-user` request. */
export function deleteAccountErrorMessage(
  error: DeleteAccountError | null | undefined,
): string {
  return errorMessageFor(error, {
    codes: messages,
    codesFirst: true,
    fallback: authErrorMessage,
  });
}
