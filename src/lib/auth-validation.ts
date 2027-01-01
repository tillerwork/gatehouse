import {
  defaultTranslator,
  type MessageKey,
  type Translator,
} from "@/lib/i18n/translator";
import { passwordPolicy } from "@/lib/password-policy";

/**
 * Client-side checks for the sign-in and sign-up forms. They exist to give
 * fast, specific feedback; the server (Better Auth) still enforces every rule
 * and is the only real authority.
 *
 * Everything here is pure and has no server-only imports, so it runs in the
 * browser and is unit tested directly. Each message helper takes the page's
 * `Translator` as its last argument; it defaults to English.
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

export function validateEmail(
  email: string,
  { t }: Translator = defaultTranslator,
): string | undefined {
  const trimmed = email.trim();
  if (!trimmed) return t("validation.emailRequired");
  if (!EMAIL_PATTERN.test(trimmed)) return t("validation.emailInvalid");
  return undefined;
}

/** Length rules for a new password, matching the server's `passwordPolicy`. */
export function validateNewPassword(
  password: string,
  { t }: Translator = defaultTranslator,
): string | undefined {
  if (!password) return t("validation.newPasswordRequired");
  if (password.length < passwordPolicy.minLength) {
    return t("validation.tooShort", { min: passwordPolicy.minLength });
  }
  if (password.length > passwordPolicy.maxLength) {
    return t("validation.tooLong", { max: passwordPolicy.maxLength });
  }
  return undefined;
}

export function validateSignIn(
  values: SignInValues,
  translator: Translator = defaultTranslator,
): FieldErrors<SignInValues> {
  const { t } = translator;
  const errors: FieldErrors<SignInValues> = {};
  const identifier = values.identifier.trim();
  if (!identifier) {
    errors.identifier = t("validation.identifierRequired");
  } else if (identifier.includes("@")) {
    // Only emails get a format check. A username that breaks the rules
    // cannot belong to anyone, so the server's "invalid email, username or
    // password" is the right answer for it.
    const email = validateEmail(identifier, translator);
    if (email) errors.identifier = email;
  }
  // Only presence is checked: an existing password is whatever the server
  // accepts, and hinting at length rules here would leak nothing useful.
  if (!values.password) errors.password = t("validation.passwordRequired");
  return errors;
}

export function validateSignUp(
  values: SignUpValues,
  translator: Translator = defaultTranslator,
): FieldErrors<SignUpValues> {
  const { t } = translator;
  const errors: FieldErrors<SignUpValues> = {};
  const name = values.name.trim();
  if (!name) {
    errors.name = t("validation.nameRequired");
  } else if (name.length > NAME_MAX_LENGTH) {
    errors.name = t("validation.tooLong", { max: NAME_MAX_LENGTH });
  }
  const email = validateEmail(values.email, translator);
  if (email) errors.email = email;
  const password = validateNewPassword(values.password, translator);
  if (password) errors.password = password;
  if (!values.confirmPassword) {
    errors.confirmPassword = t("validation.confirmPasswordRequired");
  } else if (values.confirmPassword !== values.password) {
    errors.confirmPassword = t("validation.passwordsMismatch");
  }
  return errors;
}

export function validateResetPassword(
  values: ResetPasswordValues,
  translator: Translator = defaultTranslator,
): FieldErrors<ResetPasswordValues> {
  const { t } = translator;
  const errors: FieldErrors<ResetPasswordValues> = {};
  const password = validateNewPassword(values.password, translator);
  if (password) errors.password = password;
  if (!values.confirmPassword) {
    errors.confirmPassword = t("validation.confirmNewPasswordRequired");
  } else if (values.confirmPassword !== values.password) {
    errors.confirmPassword = t("validation.passwordsMismatch");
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

/** An error as Better Auth's client returns it (`const { error } = ...`). */
export type AuthClientError = {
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
 * Auth's messages are written for end users ("Invalid email or password")
 * but only in English, so:
 *
 * - 429 and an unverified email get the app's own message in any language.
 * - In English, Better Auth's message is shown as-is.
 * - In other languages, a code the dictionary knows (`serverError.<CODE>`)
 *   gets its translation, and any other code the generic message, so no
 *   English text from the server appears on a translated page.
 * - A network failure or an error without a message gets the generic
 *   message.
 */
export function authErrorMessage(
  error: AuthClientError | null | undefined,
  { locale, t, has }: Translator = defaultTranslator,
): string {
  if (error?.status === 429) return t("error.tooManyAttempts");
  if (isEmailNotVerified(error)) return t("error.emailNotVerified");
  const message = error?.message?.trim();
  if (locale === "en" && message) return message;
  const key = error?.code ? `serverError.${error.code}` : "";
  if (has(key)) return t(key);
  return t("error.generic");
}

/**
 * How one flow explains the errors its Better Auth calls can answer with,
 * for `flowErrorMessage()`. Every field is optional; an empty object gives
 * the common answers only.
 */
export type FlowErrorMessages = {
  /** The flow's own message for each Better Auth error code it explains. */
  codes?: Readonly<Record<string, string>>;
  /**
   * Codes whose server message is shown as it is (trimmed): the app's own
   * plugins write those for users, such as `INVALID_USERNAME` with the
   * reason the name was refused.
   */
  serverMessageCodes?: readonly string[];
  /**
   * The answer to a 401, saying what to sign in again for ("Sign in again
   * to save your profile."). Without it a 401 is treated like any other
   * error.
   */
  signedOut?: string;
  /** The answer to a 429; the common "Too many attempts" message if unset. */
  tooManyRequests?: string;
  /**
   * Look `codes` up before the 401 and 429 answers. Only for flows whose
   * endpoints answer 429 with a code of their own, such as two-factor's
   * `ACCOUNT_TEMPORARILY_LOCKED`; Better Auth's rate limiter sends none.
   */
  codesFirst?: boolean;
  /** The answer to anything else; the common generic message if unset. */
  fallback?: (error: AuthClientError | null | undefined) => string;
};

/**
 * Turns an error from the auth client into the message one flow shows, so
 * every form answers 401, 429 and unknown errors the same way. In order:
 *
 * 1. a 429 gets `tooManyRequests` (or "Too many attempts"),
 * 2. a 401 gets `signedOut`, when the flow has one,
 * 3. a code in `codes` gets its message (first of all with `codesFirst`),
 * 4. a code in `serverMessageCodes` gets the server's message, if any,
 * 5. anything else gets `fallback` (or "Something went wrong").
 *
 * Codes are looked up as own keys only, so a code such as `toString` never
 * reaches `Object.prototype`. The common answers come from the translator,
 * English by default.
 */
export function flowErrorMessage(
  error: AuthClientError | null | undefined,
  flow: FlowErrorMessages,
  { t }: Translator = defaultTranslator,
): string {
  const code = error?.code;
  const known =
    code && flow.codes && Object.hasOwn(flow.codes, code)
      ? flow.codes[code]
      : undefined;
  if (flow.codesFirst && known !== undefined) return known;
  if (error?.status === 429) {
    return flow.tooManyRequests ?? t("error.tooManyAttempts");
  }
  if (error?.status === 401 && flow.signedOut) return flow.signedOut;
  if (known !== undefined) return known;
  if (code && flow.serverMessageCodes?.includes(code)) {
    const message = error?.message?.trim();
    if (message) return message;
  }
  return flow.fallback ? flow.fallback(error) : t("error.generic");
}

/**
 * Translates a table of dictionary keys by error code into the `codes` of
 * `FlowErrorMessages`, for flows whose messages live in the dictionary.
 */
export function translatedCodes(
  keys: Readonly<Record<string, MessageKey>>,
  { t }: Translator,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(keys).map(([code, key]) => [code, t(key)]),
  );
}
