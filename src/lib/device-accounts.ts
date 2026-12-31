/**
 * Several signed-in accounts in one browser ("device accounts"), with the
 * rules in one place. Pure, so both the server (`session.ts`, the server
 * actions) and the client (`UserMenu`, `DeviceAccountList`) use it.
 *
 * Better Auth's `multiSession` plugin keeps one extra signed cookie per
 * account the browser has signed in to (`<session cookie>_multi-<token>`),
 * each `HttpOnly` and `SameSite=Lax` like the session cookie. Signing in to
 * another account adds one and makes that account the active one; the user
 * menu lists the others and switches back.
 *
 * - At most `MAXIMUM_DEVICE_ACCOUNTS` accounts are kept per browser. A
 *   sign-in past the limit still signs in, but is not added to the list.
 * - Switching only works for sessions this browser holds: Better Auth looks
 *   the token up through its own signed cookie, so a token from another
 *   browser is refused (401 `INVALID_SESSION_TOKEN`).
 * - Session tokens never reach the browser's JavaScript. The list endpoint
 *   (`LIST_DEVICE_SESSIONS_PATH`) is closed over HTTP; the server lists the
 *   accounts with `listDeviceAccounts()` in `session.ts` and gives the
 *   client only `DeviceAccount` rows, keyed by session id.
 * - Expired sessions and banned accounts drop out of the list, and a banned
 *   account cannot be switched to.
 * - Signing out (`authClient.signOut`) signs out of every account in this
 *   browser; "Sign out" on one account ends only that session.
 */

/** The most accounts one browser keeps signed in at once. */
export const MAXIMUM_DEVICE_ACCOUNTS = 3;

/** Better Auth's list endpoint, closed over HTTP (`disabledPaths`). */
export const LIST_DEVICE_SESSIONS_PATH = "/multi-session/list-device-sessions";

/** Better Auth's switch endpoint. */
export const SET_ACTIVE_SESSION_PATH = "/multi-session/set-active";

/**
 * The query parameter that lets a signed-in user open `/sign-in` (and the
 * `/two-factor` step after it) to add another account; without it they are
 * sent on, as before.
 */
export const ADD_ACCOUNT_PARAM = "addAccount";

/** Where "Add another account" goes. */
export const ADD_ACCOUNT_PATH = `/sign-in?${ADD_ACCOUNT_PARAM}=1`;

/** Where the browser goes after switching to another account. */
export const AFTER_SWITCH_PATH = "/dashboard";

/** The route handler the user menu reads the accounts from. */
export const DEVICE_ACCOUNTS_API_PATH = "/api/device-accounts";

/** One account this browser is signed in to, as the user menu shows it. */
export type DeviceAccount = {
  /** The account's session id (never its token); the actions take it. */
  sessionId: string;
  name: string;
  email: string;
  image: string | null;
  /** True for the account this request is signed in as. */
  current: boolean;
};

/** Whether a query string (with or without `?`) asks to add an account. */
export function isAddingAccount(search: string): boolean {
  return new URLSearchParams(search).get(ADD_ACCOUNT_PARAM) === "1";
}

/** Whether `user` is banned right now (a ban with a past end has lapsed). */
export function isBanActive(
  user: { banned?: boolean | null; banExpires?: Date | string | null },
  now: Date = new Date(),
): boolean {
  if (!user.banned) return false;
  if (!user.banExpires) return true;
  return new Date(user.banExpires).getTime() > now.getTime();
}

/** One entry of Better Auth's `listDeviceSessions` answer (server only). */
export type DeviceSessionItem = {
  session: { id: string; token: string; expiresAt: Date | string };
  user: {
    name: string;
    email: string;
    image?: string | null;
    banned?: boolean | null;
    banExpires?: Date | string | null;
  };
};

/**
 * Turns Better Auth's device sessions into the rows the menu shows: no
 * tokens, no expired sessions, no banned accounts, the current account
 * first and the rest in the order the browser signed in.
 */
export function toDeviceAccounts(
  items: readonly DeviceSessionItem[],
  currentToken: string,
  now: Date = new Date(),
): DeviceAccount[] {
  return items
    .filter(
      (item) =>
        new Date(item.session.expiresAt).getTime() > now.getTime() &&
        !isBanActive(item.user, now),
    )
    .map((item) => ({
      sessionId: item.session.id,
      name: item.user.name,
      email: item.user.email,
      image: item.user.image ?? null,
      current: item.session.token === currentToken,
    }))
    .sort((a, b) => Number(b.current) - Number(a.current));
}

/** Whether another account can still be added in this browser. */
export function canAddAccount(accountCount: number): boolean {
  return accountCount < MAXIMUM_DEVICE_ACCOUNTS;
}

/** What the switch and sign-out server actions answer. */
export type DeviceAccountActionResult =
  { ok: true } | { ok: false; error: string };

/** What the menu says when an action on an account fails. */
export const DEVICE_ACCOUNT_ERRORS = {
  "not-found":
    "That account is no longer signed in here. Sign in to it again to add it back.",
  failed: "Something went wrong. Try again.",
} as const;
