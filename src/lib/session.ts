import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "@/lib/auth";
import { SIGN_IN_PATH, signInRedirect } from "@/lib/route-protection";
import { unlinkDecision } from "@/lib/sign-in-methods";

/** The signed-in user and their session, as returned by Better Auth. */
export type Session = typeof auth.$Infer.Session;

/**
 * Returns the session for the current request, or `null` when nobody is
 * signed in or the session cookie is invalid or expired. Reads the incoming
 * request headers, so it works in server components, server actions and route
 * handlers. Using it opts the route into dynamic rendering.
 *
 * Wrapped in React `cache`, so several server components rendering the same
 * request share one lookup. Server actions and route handlers are not part
 * of a render pass, so there every call asks Better Auth again.
 */
export const getSession = cache(async (): Promise<Session | null> =>
  auth.api.getSession({ headers: await headers() }),
);

/**
 * One sign-in method linked to the signed-in user. Only what pages need:
 * tokens, scopes and the provider's own account id are left out on purpose.
 */
export type LinkedAccount = {
  /** `credential` for email and password, or the OAuth provider: `github`, `google`. */
  providerId: string;
  /** When it was linked. */
  createdAt: Date;
};

/**
 * The sign-in methods linked to the current request's user, or `[]` when
 * nobody is signed in. Better Auth looks them up for the session's own user
 * (`listUserAccounts`), so a request can never list someone else's accounts.
 *
 * Wrapped in React `cache` like `getSession`. Protected pages still call
 * `requireSession()` first; this does not redirect.
 */
export const getLinkedAccounts = cache(async (): Promise<LinkedAccount[]> => {
  const session = await getSession();
  if (!session) return [];
  const accounts = await auth.api.listUserAccounts({
    headers: await headers(),
  });
  return accounts.map(({ providerId, createdAt }) => ({
    providerId,
    createdAt: new Date(createdAt),
  }));
});

/**
 * What `unlinkProvider` did: `unlinked`, or why it refused. `not-fresh`
 * means Better Auth wants a recent sign-in before removing a sign-in method
 * (the session is older than its `freshAge`, one day by default).
 */
export type UnlinkOutcome =
  "unlinked" | "last-method" | "not-linked" | "not-fresh";

/** The `code` of a Better Auth `APIError`, or `undefined` for anything else. */
function authErrorCode(error: unknown): string | undefined {
  const code = (error as { body?: { code?: unknown } } | null)?.body?.code;
  return typeof code === "string" ? code : undefined;
}

/**
 * Removes every account of `providerId` (such as `github`) from the signed-in
 * user, unless that would leave them no way to sign in (see
 * `unlinkDecision`). Throws `UnauthorizedError` when nobody is signed in.
 *
 * Better Auth looks the accounts up for the session's own user, so a request
 * can never remove someone else's account, and it refuses on its own to
 * unlink the last one. Callers still check that `providerId` is a provider
 * the user may manage.
 */
export async function unlinkProvider(
  providerId: string,
): Promise<UnlinkOutcome> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  const requestHeaders = await headers();

  const accounts = await auth.api.listUserAccounts({
    headers: requestHeaders,
  });
  const decision = unlinkDecision(accounts, providerId);
  if (decision !== "allowed") return decision;

  for (const account of accounts) {
    if (account.providerId !== providerId) continue;
    try {
      await auth.api.unlinkAccount({
        headers: requestHeaders,
        body: { accountId: account.id },
      });
    } catch (error) {
      const code = authErrorCode(error);
      if (code === "SESSION_NOT_FRESH") return "not-fresh";
      if (code === "FAILED_TO_UNLINK_LAST_ACCOUNT") return "last-method";
      throw error;
    }
  }
  return "unlinked";
}

export type RequireSessionOptions = {
  /**
   * Where to send the user after they sign in, such as `/settings`. Must be
   * a same-origin relative path; anything else is dropped and the redirect
   * goes to plain `/sign-in` (see `signInRedirect`).
   */
  callbackURL?: string;
};

/**
 * For server components (pages and layouts): returns the session, or
 * redirects to `/sign-in` when there is none. A missing, forged or expired
 * session cookie all count as "none", because Better Auth validates the
 * cookie against the database on every call.
 *
 * This is the real check that `src/proxy.ts` only approximates. Call it in
 * every protected page as well as its layout: layouts do not re-render on
 * client-side navigation, so a layout check alone is not enough.
 *
 * `redirect()` works by throwing, so do not call this inside a `try` block.
 */
export async function requireSession(
  options: RequireSessionOptions = {},
): Promise<Session> {
  const session = await getSession();
  if (!session) {
    redirect(
      options.callbackURL ? signInRedirect(options.callbackURL) : SIGN_IN_PATH,
    );
  }
  return session;
}

/** Thrown by `requireActionSession` when the request has no valid session. */
export class UnauthorizedError extends Error {
  readonly status = 401;

  constructor(message = "You must be signed in to do that.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

/**
 * For server actions: returns the session, or throws `UnauthorizedError`
 * when there is none. Actions are reachable by a direct POST from anywhere,
 * so every action that reads or changes a user's data must start with this
 * (or `requireSession` when a redirect is the better answer).
 */
export async function requireActionSession(): Promise<Session> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  return session;
}

/**
 * The 401 a route handler answers with when nobody is signed in. Marked
 * `no-store` so no cache keeps it for a later, signed-in request.
 */
export function unauthorizedResponse(): Response {
  return Response.json(
    { error: "Unauthorized" },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * For route handlers: wraps a handler so it runs only with a valid session,
 * which it gets as its first argument; without one the request gets
 * `unauthorizedResponse()` and the handler never runs. The other arguments
 * (the request and the route context) are passed through unchanged.
 *
 * ```ts
 * export const GET = withSession(async (session, request: Request) =>
 *   Response.json({ id: session.user.id }),
 * );
 * ```
 */
export function withSession<Args extends unknown[]>(
  handler: (session: Session, ...args: Args) => Response | Promise<Response>,
): (...args: Args) => Promise<Response> {
  return async (...args) => {
    const session = await getSession();
    if (!session) return unauthorizedResponse();
    return handler(session, ...args);
  };
}
