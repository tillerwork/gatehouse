/**
 * Several signed-in accounts in one browser (pure, shared by client and
 * server).
 *
 * Better Auth's `multiSession` plugin keeps, next to the session cookie, one
 * signed `HttpOnly` cookie per account signed in in this browser
 * (`gatehouse.session_token_multi-<token>`), with the session cookie's
 * attributes. Signing in again adds the new account (and replaces an older
 * session of the same account); switching makes one of those sessions the
 * active one. Only a session this browser holds a signed cookie for can be
 * switched to, so a token from another browser is refused.
 *
 * The user menu never sees a session token: it lists, switches and signs
 * out through server actions (`src/app/actions/accounts.ts`), which call
 * `listDeviceAccounts()`, `switchDeviceAccount()` and
 * `signOutDeviceAccount()` in `session.ts` with a session id, and
 * `toDeviceAccounts()` below drops the tokens.
 */

/**
 * The most accounts one browser keeps signed in at once. A sign-in past the
 * limit still signs in, but that account is not added to the list.
 */
export const MAXIMUM_DEVICE_SESSIONS = 3;

/** Options for Better Auth's `multiSession` plugin. */
export const multiSessionPluginOptions = {
  maximumSessions: MAXIMUM_DEVICE_SESSIONS,
} as const;

/**
 * The query parameter that lets a signed-in user open `/sign-in` (and the
 * `/two-factor` step after it) to add another account. Without it, the
 * proxy sends signed-in users from those pages to the dashboard.
 */
export const ADD_ACCOUNT_PARAM = "addAccount";

/**
 * Where "Add another account" goes: `/sign-in` (`SIGN_IN_PATH` in
 * `route-protection.ts`, which imports this file) in add-account mode.
 */
export const ADD_ACCOUNT_PATH = `/sign-in?${ADD_ACCOUNT_PARAM}=1`;

/** True when a query string (with or without `?`) asks to add an account. */
export function isAddAccountSearch(search: string): boolean {
  return new URLSearchParams(search).get(ADD_ACCOUNT_PARAM) === "1";
}

/** `url` (a relative path, maybe with a query) with `addAccount=1` added. */
export function withAddAccount(url: string): string {
  const [path, query = ""] = url.split("?", 2);
  const params = new URLSearchParams(query);
  params.set(ADD_ACCOUNT_PARAM, "1");
  return `${path}?${params}`;
}

/** One account signed in in this browser, as the user menu shows it. */
export type DeviceAccount = {
  /** The session's id (not its token), used to switch or sign out. */
  sessionId: string;
  name: string;
  email: string;
  image: string | null;
  /** True for the account this request is signed in as. */
  current: boolean;
};

/** What Better Auth's `listDeviceSessions` returns for each session. */
export type DeviceSessionInput = {
  session: { id: string; token: string; expiresAt: Date | string };
  user: {
    id: string;
    name: string;
    email: string;
    image?: string | null;
    banned?: boolean | null;
  };
};

/**
 * The accounts to show, from Better Auth's device sessions: expired
 * sessions and banned accounts are dropped, each account appears once, the
 * current one comes first, and tokens are left out.
 */
export function toDeviceAccounts(
  items: readonly DeviceSessionInput[],
  currentToken: string,
  now: Date = new Date(),
): DeviceAccount[] {
  const seen = new Set<string>();
  const accounts: DeviceAccount[] = [];
  const live = items.filter(
    (item) =>
      new Date(item.session.expiresAt).getTime() > now.getTime() &&
      item.user.banned !== true,
  );
  // The current session wins over another session of the same account.
  live.sort(
    (a, b) =>
      Number(b.session.token === currentToken) -
      Number(a.session.token === currentToken),
  );
  for (const { session, user } of live) {
    if (seen.has(user.id)) continue;
    seen.add(user.id);
    accounts.push({
      sessionId: session.id,
      name: user.name,
      email: user.email,
      image: user.image ?? null,
      current: session.token === currentToken,
    });
  }
  return accounts;
}

/** Shown when switching to or signing out of an account fails. */
export const ACCOUNT_NOT_AVAILABLE_MESSAGE =
  "That account is no longer signed in here. Sign in to it again.";
