import { safeCallbackURL } from "@/lib/auth-validation";

/**
 * Shared pieces of the magic link (email sign-in link) flow. Pure and free
 * of server-only imports, so the sign-in page and the auth server both use
 * them.
 *
 * The flow:
 * 1. On `/sign-in`, "Email me a sign-in link" posts the email to Better
 *    Auth's `/api/auth/sign-in/magic-link` (`authClient.signIn.magicLink`).
 *    The answer is the same `{ status: true }` for every address. A link is
 *    emailed only when the address belongs to an account that may use it:
 *    unknown addresses get nothing (the link never creates an account), and
 *    accounts with two-factor authentication get a short note saying to sign
 *    in with their password and code instead.
 * 2. The email links to Better Auth's own endpoint,
 *    `<BETTER_AUTH_URL>/api/auth/magic-link/verify?token=...`. Opening it
 *    signs the user in and redirects to the page they were trying to reach
 *    (a same-site path, `/dashboard` by default). An unknown, used or
 *    expired link redirects to `/sign-in?via=magic-link&error=INVALID_TOKEN`
 *    instead (`via` keeps it apart from OAuth errors, which the social
 *    buttons show from the same page's `?error=`).
 * 3. A link works once (Better Auth consumes the token as it signs the user
 *    in) and for `MAGIC_LINK_TOKEN_TTL_SECONDS`. Only a hash of the token is
 *    stored, so a copy of the database holds no working links.
 *
 * Opening a link proves the user controls the inbox, so an account whose
 * email was not verified yet becomes verified; Better Auth then removes any
 * password or linked account it had before (whoever set those never proved
 * they own the address) and ends its sessions.
 */

/** Marks a `/sign-in` URL as the end of a failed sign-in link. */
export const MAGIC_LINK_ERROR_SOURCE = "magic-link";

/**
 * Where links send the user when they fail; Better Auth (or the two-factor
 * guard) adds `&error=<code>`.
 */
export const MAGIC_LINK_ERROR_PATH = `/sign-in?via=${MAGIC_LINK_ERROR_SOURCE}`;

/** How long a sign-in link stays valid, in seconds (10 minutes). */
export const MAGIC_LINK_TOKEN_TTL_SECONDS = 10 * 60;

/** Better Auth's path for asking for a link, relative to `/api/auth`. */
export const MAGIC_LINK_SIGN_IN_PATH = "/sign-in/magic-link";

/** Better Auth's path the emailed link opens, relative to `/api/auth`. */
export const MAGIC_LINK_VERIFY_PATH = "/magic-link/verify";

/**
 * The error code a link gets when its account turned on two-factor
 * authentication after the link was sent. Links do not ask for a code, so
 * they never sign in an account that has one.
 */
export const MAGIC_LINK_TWO_FACTOR_REQUIRED = "TWO_FACTOR_REQUIRED";

/**
 * Returns Better Auth's link `url` with its redirects pinned: the success
 * callback becomes a same-site path (`safeCallbackURL`, `/dashboard` when
 * the request asked for anything else), failures always land on
 * `MAGIC_LINK_ERROR_PATH`, and the new-user callback is dropped (links never
 * create accounts). Better Auth copies whatever the caller sent into the
 * link and checks it against the trusted origins when the link is opened;
 * pinning it here also keeps links off other trusted origins.
 */
export function withMagicLinkCallbacks(url: string): string {
  const link = new URL(url);
  link.searchParams.set(
    "callbackURL",
    safeCallbackURL(link.searchParams.get("callbackURL")),
  );
  link.searchParams.set("errorCallbackURL", MAGIC_LINK_ERROR_PATH);
  link.searchParams.delete("newUserCallbackURL");
  return link.toString();
}

function paramsFrom(search: URLSearchParams | string): URLSearchParams {
  return typeof search === "string" ? new URLSearchParams(search) : search;
}

/** True when the URL is a sign-in link's failure page, not an OAuth error. */
export function isMagicLinkError(search: URLSearchParams | string): boolean {
  const params = paramsFrom(search);
  return (
    params.get("via") === MAGIC_LINK_ERROR_SOURCE &&
    Boolean(params.get("error"))
  );
}

/**
 * The message `/sign-in` shows after a link failed, or `null` when the URL
 * is not a failed link. Codes are never shown verbatim: they come from the
 * URL, so anyone could put text there.
 */
export function magicLinkErrorMessage(
  search: URLSearchParams | string,
): string | null {
  const params = paramsFrom(search);
  if (!isMagicLinkError(params)) return null;
  const error = params.get("error");
  if (error === MAGIC_LINK_TWO_FACTOR_REQUIRED) {
    return "This account uses two-factor authentication, so sign-in links are turned off for it. Sign in with your password and code.";
  }
  if (error === "BANNED_USER") {
    return "This account is suspended, so it cannot sign in. Contact support if you think this is a mistake.";
  }
  if (error === "INVALID_TOKEN") {
    return "That sign-in link has expired or was already used. Ask for a new one.";
  }
  return "That sign-in link did not work. Ask for a new one, or sign in another way.";
}
