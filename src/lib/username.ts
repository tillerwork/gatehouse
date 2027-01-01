import { defaultTranslator } from "@/lib/i18n/translator";

/**
 * Shared pieces of username sign-in. Pure and free of server-only imports,
 * so the profile form, the sign-in form and the auth server use the same
 * rules.
 *
 * The flow: a signed-in user picks a username on `/settings/profile`
 * (`UsernameForm`), which saves it with `authClient.updateUser`. Better
 * Auth's `username` plugin stores it in `user.username` (unique) after
 * `normalizeUsername`, so it is always lower case. From then on the sign-in
 * form accepts the email or the username in the same field: anything with
 * an "@" is an email (usernames cannot contain one), anything else goes to
 * `/sign-in/username` with the password. Users with two-factor on still go
 * to the code step, as with email sign-in.
 *
 * On the server, `username-plugin.ts` gives Better Auth's plugin these
 * rules as its validator, and a small guard plugin checks them first so
 * the answers say what is wrong. Usernames are set only from the profile
 * page by a signed-in user: sign-up refuses a username (so it cannot be
 * used to test which names are taken without an account), and Better
 * Auth's `/is-username-available` is turned off for the same reason. At
 * sign-in, an unknown username, a username that breaks the rules and a
 * wrong password all get the same 401 `INVALID_USERNAME_OR_PASSWORD`.
 */

/** The shortest username, in characters. */
export const USERNAME_MIN_LENGTH = 3;

/** The longest username, in characters. */
export const USERNAME_MAX_LENGTH = 30;

/**
 * Names nobody can take: they could pass for the app, its staff or a
 * system address. Compared after `normalizeUsername`.
 */
export const RESERVED_USERNAMES: ReadonlySet<string> = new Set([
  "abuse",
  "admin",
  "administrator",
  "api",
  "auth",
  "dashboard",
  "gatehouse",
  "help",
  "hostmaster",
  "info",
  "mail",
  "me",
  "moderator",
  "noreply",
  "no_reply",
  "null",
  "official",
  "owner",
  "postmaster",
  "root",
  "security",
  "settings",
  "staff",
  "support",
  "system",
  "undefined",
  "webmaster",
  "www",
]);

/** Error codes the server answers with when a username breaks a rule. */
export const INVALID_USERNAME = "INVALID_USERNAME";
export const USERNAME_NOT_ON_SIGN_UP = "USERNAME_NOT_ON_SIGN_UP";

/** Better Auth's error codes for usernames (from its `username` plugin). */
export const USERNAME_IS_ALREADY_TAKEN = "USERNAME_IS_ALREADY_TAKEN";
export const INVALID_USERNAME_OR_PASSWORD = "INVALID_USERNAME_OR_PASSWORD";

/** Better Auth's error code for a wrong email or password. */
export const INVALID_EMAIL_OR_PASSWORD = "INVALID_EMAIL_OR_PASSWORD";

// Lower-case letters, digits, "." and "_"; starts and ends with a letter or
// digit. Checked after `normalizeUsername`, so capitals are fine as typed.
const USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9._]*[a-z0-9])?$/;

/** How a username is stored and looked up: trimmed and lower case. */
export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * A username: `USERNAME_MIN_LENGTH` to `USERNAME_MAX_LENGTH` characters of
 * letters, digits, dots and underscores, starting and ending with a letter
 * or digit, no two dots in a row and not a reserved name. Returns the
 * problem, or `undefined` when the username is fine.
 */
export function validateUsername(raw: string): string | undefined {
  const username = normalizeUsername(raw);
  if (!username) return "Enter a username.";
  if (username.length < USERNAME_MIN_LENGTH) {
    return `Use at least ${USERNAME_MIN_LENGTH} characters.`;
  }
  if (username.length > USERNAME_MAX_LENGTH) {
    return `Use at most ${USERNAME_MAX_LENGTH} characters.`;
  }
  if (!USERNAME_PATTERN.test(username) || username.includes("..")) {
    return "Use only letters, numbers, dots and underscores, starting and ending with a letter or number.";
  }
  if (RESERVED_USERNAMES.has(username)) {
    return "That username is reserved. Try another.";
  }
  return undefined;
}

/** True when `raw` passes `validateUsername`. */
export function isValidUsername(raw: string): boolean {
  return validateUsername(raw) === undefined;
}

/**
 * How the sign-in form reads its "Email or username" field: an email when
 * it has an "@" (a username never does), a username otherwise.
 */
export function signInIdentifier(
  raw: string,
): { kind: "email"; email: string } | { kind: "username"; username: string } {
  const value = raw.trim();
  return value.includes("@")
    ? { kind: "email", email: value }
    : { kind: "username", username: value };
}

type UsernameError = {
  code?: string | null;
  message?: string | null;
  status?: number;
};

/** What the profile form shows for a failed username update. */
export function usernameErrorMessage(
  error: UsernameError | null | undefined,
): string {
  if (error?.status === 429) {
    return "Too many attempts. Wait a moment and try again.";
  }
  if (error?.status === 401) {
    return "Your session has ended. Sign in again to save your username.";
  }
  if (error?.code === USERNAME_IS_ALREADY_TAKEN) {
    return "That username is taken. Try another.";
  }
  if (error?.code === INVALID_USERNAME && error.message) {
    return error.message;
  }
  return "Something went wrong. Please try again.";
}

/** The one message the sign-in form shows for a wrong identifier or password. */
export const INVALID_CREDENTIALS_MESSAGE = defaultTranslator.t(
  "error.invalidCredentials",
);

/**
 * True for the sign-in failures that only mean "these do not match": the
 * form shows `INVALID_CREDENTIALS_MESSAGE` for both, so it reads the same
 * whichever way the user signed in.
 */
export function isInvalidCredentials(
  error: UsernameError | null | undefined,
): boolean {
  return (
    error?.code === INVALID_EMAIL_OR_PASSWORD ||
    error?.code === INVALID_USERNAME_OR_PASSWORD
  );
}
