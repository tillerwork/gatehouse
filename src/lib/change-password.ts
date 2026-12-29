import {
  authErrorMessage,
  validateNewPassword,
  type FieldErrors,
} from "@/lib/auth-validation";

/**
 * Shared pieces of changing the password from settings. Pure and free of
 * server-only imports, so the form on `/settings/security` and the tests use
 * them.
 *
 * The flow:
 * 1. `/settings/security` shows `ChangePasswordForm` to users who have a
 *    password (a `credential` account). GitHub/Google-only users have none to
 *    change, so they are told to set one through "Forgot your password?".
 * 2. The form checks the fields here (the new password follows the same
 *    length rules as sign-up, `validateNewPassword` in `auth-validation.ts`)
 *    and calls Better Auth's `/change-password` over HTTP, so the rate limit
 *    in `rate-limit.ts` applies.
 * 3. Better Auth needs a signed-in session, checks the current password
 *    (400 `INVALID_PASSWORD` when it is wrong, and nothing changes) and the
 *    new password's length, then saves the new hash.
 * 4. With `revokeOtherSessions` (on by default) every session of the user is
 *    deleted in the same transaction and this browser gets a new session
 *    cookie, so every other device is signed out at once.
 */

export type ChangePasswordValues = {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
};

/** Whether the form starts with "Sign out of all other devices" checked. */
export const REVOKE_OTHER_SESSIONS_BY_DEFAULT = true;

export function validateChangePassword(
  values: ChangePasswordValues,
): FieldErrors<ChangePasswordValues> {
  const errors: FieldErrors<ChangePasswordValues> = {};
  if (!values.currentPassword) {
    errors.currentPassword = "Enter your current password.";
  }
  const newPassword = validateNewPassword(values.newPassword);
  if (newPassword) {
    errors.newPassword = newPassword;
  } else if (
    values.currentPassword &&
    values.newPassword === values.currentPassword
  ) {
    errors.newPassword = "Choose a password different from your current one.";
  }
  if (!values.confirmPassword) {
    errors.confirmPassword = "Enter your new password again.";
  } else if (values.confirmPassword !== values.newPassword) {
    errors.confirmPassword = "Passwords do not match.";
  }
  return errors;
}

type ChangePasswordError = {
  code?: string | null;
  message?: string | null;
  status?: number;
};

const messages: Record<string, string> = {
  INVALID_PASSWORD: "Your current password is not right.",
  CREDENTIAL_ACCOUNT_NOT_FOUND:
    "Your account has no password yet. Use “Forgot your password?” to set one.",
};

/** The message the form shows when Better Auth refuses the change. */
export function changePasswordErrorMessage(
  error: ChangePasswordError | null | undefined,
): string {
  if (error?.status !== 429 && error?.code && messages[error.code]) {
    return messages[error.code];
  }
  return authErrorMessage(error);
}

/** What the form says once the password is changed. */
export function changePasswordSuccessMessage(
  revokedOtherSessions: boolean,
): string {
  return revokedOtherSessions
    ? "Your password has been changed, and you have been signed out on every other device."
    : "Your password has been changed.";
}
