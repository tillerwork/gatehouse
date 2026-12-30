import { passwordPolicy } from "@/lib/password-policy";

/**
 * Client-side checks for the sign-in and sign-up forms. They exist to give
 * fast, specific feedback; the server (Better Auth) still enforces every rule
 * and is the only real authority.
 *
 * Everything here is pure and has no server-only imports, so it runs in the
 * browser and is unit tested directly.
 */

export type SignInValues = {
  /** An email address or a username, as typed in the one sign-in field. */
  identifier: string;
  password: string;
};

export type SignUpValues = {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
};

export type ResetPasswordValues = {
  password: string;
  confirmPassword: string;
};

/** Field name to error message; a field with no entry is valid. */
export type FieldErrors<T> = Partial<Record<keyof T, string>>;

/** Where users land after signing in or up when no `callbackURL` is given. */
export const DEFAULT_AUTH_REDIRECT = "/dashboard";

export const NAME_MAX_LENGTH = 100;

// Deliberately loose: one "@", something before it, a dot in the domain and
// no whitespace. The server and the verification email do the real check.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(email: string): string | undefined {
  const trimmed = email.trim();
  if (!trimmed) return "Enter your email address.";
  if (!EMAIL_PATTERN.test(trimmed)) {
    return "Enter a valid email address, like name@example.com.";
  }
  return undefined;
}

/** Length rules for a new password, matching the server's `passwordPolicy`. */
export function validateNewPassword(password: string): string | undefined {
  if (!password) return "Enter a password.";
  if (password.length < passwordPolicy.minLength) {
    return `Use at least ${passwordPolicy.minLength} characters.`;
  }
  if (password.length > passwordPolicy.maxLength) {
    return `Use at most ${passwordPolicy.maxLength} characters.`;
  }
  return undefined;
}

export function validateSignIn(
  values: SignInValues,
): FieldErrors<SignInValues> {
  const errors: FieldErrors<SignInValues> = {};
  const identifier = values.identifier.trim();
  if (!identifier) {
    errors.identifier = "Enter your email or username.";
  } else if (identifier.includes("@")) {
    // Only emails get a format check. A username that breaks the rules
    // cannot belong to anyone, so the server's "invalid email, username or
    // password" is the right answer for it.
    const email = validateEmail(identifier);
    if (email) errors.identifier = email;
  }
  // Only presence is checked: an existing password is whatever the server
  // accepts, and hinting at length rules here would leak nothing useful.
  if (!values.password) errors.password = "Enter your password.";
  return errors;
}

export function validateSignUp(
  values: SignUpValues,
): FieldErrors<SignUpValues> {
  const errors: FieldErrors<SignUpValues> = {};
  const name = values.name.trim();
  if (!name) {
    errors.name = "Enter your name.";
  } else if (name.length > NAME_MAX_LENGTH) {
    errors.name = `Use at most ${NAME_MAX_LENGTH} characters.`;
  }
  const email = validateEmail(values.email);
  if (email) errors.email = email;
  const password = validateNewPassword(values.password);
  if (password) errors.password = password;
  if (!values.confirmPassword) {
    errors.confirmPassword = "Enter your password again.";
  } else if (values.confirmPassword !== values.password) {
    errors.confirmPassword = "Passwords do not match.";
  }
  return errors;
}

export function validateResetPassword(
  values: ResetPasswordValues,
): FieldErrors<ResetPasswordValues> {
  const errors: FieldErrors<ResetPasswordValues> = {};
  const password = validateNewPassword(values.password);
  if (password) errors.password = password;
  if (!values.confirmPassword) {
    errors.confirmPassword = "Enter your new password again.";
  } else if (values.confirmPassword !== values.password) {
    errors.confirmPassword = "Passwords do not match.";
  }
  return errors;
}

/** Better Auth's error code for an unknown, used or expired reset token. */
export const INVALID_TOKEN = "INVALID_TOKEN";

export function hasErrors<T>(errors: FieldErrors<T>): boolean {
  return Object.values(errors).some(Boolean);
}

/**
 * Returns `raw` if it is a safe same-origin relative path, otherwise
 * `fallback`. This is what stops `?callbackURL=https://evil.example` (an open
 * redirect) from sending a freshly signed-in user to another site.
 *
 * Accepted: paths starting with a single "/", such as `/settings?tab=2`.
 * Rejected: absolute URLs, protocol-relative `//host`, backslash tricks such
 * as `/\host` (browsers treat `\` like `/`), control characters, and anything
 * that resolves to a different origin.
 */
export function safeCallbackURL(
  raw: string | null | undefined,
  fallback: string = DEFAULT_AUTH_REDIRECT,
): string {
  if (!raw) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//")) return fallback;
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return fallback;

  const base = "http://gatehouse.invalid";
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return fallback;
  }
  if (url.origin !== base) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Reads `callbackURL` from a query string and makes it safe to navigate to. */
export function callbackURLFromSearch(search: string): string {
  return safeCallbackURL(new URLSearchParams(search).get("callbackURL"));
}

/** Better Auth's error code for signing in before verifying the email. */
export const EMAIL_NOT_VERIFIED = "EMAIL_NOT_VERIFIED";

type AuthClientError = {
  message?: string | null;
  status?: number;
  code?: string | null;
};

/** True when sign-in failed only because the email is not verified yet. */
export function isEmailNotVerified(
  error: AuthClientError | null | undefined,
): boolean {
  return error?.code === EMAIL_NOT_VERIFIED;
}

/**
 * Turns an error from the auth client into a message for the form. Better
 * Auth's messages are written for end users ("Invalid email or password"),
 * so they are shown as-is; a network failure or an error without a message
 * gets a generic fallback.
 */
export function authErrorMessage(
  error: AuthClientError | null | undefined,
): string {
  if (error?.status === 429) {
    return "Too many attempts. Wait a moment and try again.";
  }
  if (isEmailNotVerified(error)) {
    return "Verify your email address before signing in. Check your inbox for the link.";
  }
  const message = error?.message?.trim();
  return message || "Something went wrong. Please try again.";
}
