import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "@/lib/auth";
import type { OrganizationSummary } from "@/lib/organizations";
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
 * One organization the signed-in user is a member of, as pages show it.
 * `active` marks the session's active organization.
 */
export type UserOrganization = OrganizationSummary & {
  createdAt: Date;
  active: boolean;
};

/**
 * The organizations the current request's user belongs to, oldest first, or
 * `[]` when nobody is signed in. Better Auth looks them up through the
 * session user's own memberships (`listOrganizations`), so a request can
 * never list an organization the user is not a member of.
 *
 * Wrapped in React `cache` like `getSession`. Protected pages still call
 * `requireSession()` first; this does not redirect.
 */
export const getOrganizations = cache(async (): Promise<UserOrganization[]> => {
  const session = await getSession();
  if (!session) return [];
  const organizations = await auth.api.listOrganizations({
    headers: await headers(),
  });
  const activeId = session.session.activeOrganizationId ?? null;
  return organizations
    .map(({ id, name, slug, createdAt }) => ({
      id,
      name,
      slug,
      createdAt: new Date(createdAt),
      active: id === activeId,
    }))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
});

/**
 * The signed-in user's membership in the session's active organization:
 * its id and the user's role there (such as `owner` or `admin,member`), or
 * `null` when nobody is signed in, no organization is active, or the user
 * is no longer a member of it. Better Auth reads the membership for the
 * session user only (`getActiveMemberRole`).
 *
 * Pages use it to decide what to show, such as the invite form; Better Auth
 * checks the role again when the action is sent.
 */
export const getActiveMembership = cache(
  async (): Promise<{ organizationId: string; role: string } | null> => {
    const session = await getSession();
    const organizationId = session?.session.activeOrganizationId;
    if (!session || !organizationId) return null;
    try {
      const { role } = await auth.api.getActiveMemberRole({
        headers: await headers(),
      });
      return role ? { organizationId, role } : null;
    } catch (error) {
      // No membership (left, removed) or no organization: nothing to show.
      const status = authErrorStatus(error);
      if (status !== undefined && status < 500) return null;
      throw error;
    }
  },
);

/** One invitation as the invitation page shows it to its recipient. */
export type InvitationDetails = {
  id: string;
  organizationName: string;
  organizationSlug: string;
  /** The invited role, such as `member` or `admin`. */
  role: string;
  /** The invited email, which is the signed-in user's. */
  email: string;
  /** Who sent it. */
  inviterEmail: string;
  expiresAt: Date;
};

/**
 * What `getInvitationForUser` found:
 * - `ok`: a pending, unexpired invitation for this user's email.
 * - `not-found`: no such invitation, or it expired, was declined, was
 *   accepted already or was cancelled. These look the same on purpose.
 * - `wrong-recipient`: it was sent to another email address.
 * - `unverified`: it is for this email, but the email is not verified yet.
 */
export type InvitationLookup =
  | { status: "ok"; invitation: InvitationDetails }
  | { status: "not-found" | "wrong-recipient" | "unverified" };

/**
 * Looks up an invitation for the signed-in user (Better Auth's
 * `getInvitation`, which only answers its recipient). Throws
 * `UnauthorizedError` when nobody is signed in.
 */
export async function getInvitationForUser(
  invitationId: string,
): Promise<InvitationLookup> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();

  let invitation;
  try {
    invitation = await auth.api.getInvitation({
      headers: await headers(),
      query: { id: invitationId },
    });
  } catch (error) {
    const code = authErrorCode(error);
    if (code === "YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION") {
      return { status: "wrong-recipient" };
    }
    if (code === "EMAIL_VERIFICATION_REQUIRED_FOR_INVITATION") {
      return { status: "unverified" };
    }
    if (authErrorStatus(error) === 400) return { status: "not-found" };
    throw error;
  }

  return {
    status: "ok",
    invitation: {
      id: invitation.id,
      organizationName: invitation.organizationName,
      organizationSlug: invitation.organizationSlug,
      role: invitation.role,
      email: invitation.email,
      inviterEmail: invitation.inviterEmail,
      expiresAt: new Date(invitation.expiresAt),
    },
  };
}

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

/** The HTTP status of a Better Auth `APIError`, or `undefined` for other errors. */
function authErrorStatus(error: unknown): number | undefined {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === "number" ? status : undefined;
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

/**
 * One signed-in session of the current user, as `/settings/sessions` shows
 * it. The session token is left out on purpose: it is what the session
 * cookie carries, so it never leaves the server.
 */
export type ActiveSession = {
  /** The session row's id; `revokeSessionById` takes it. */
  id: string;
  /** The browser's user agent when the session was made, if known. */
  userAgent: string | null;
  /** When the user signed in. */
  createdAt: Date;
  /** When the session was last extended (Better Auth's `updatedAt`). */
  updatedAt: Date;
  /** True for the session of the request itself ("this device"). */
  current: boolean;
};

/**
 * What `listActiveSessions` found. `not-fresh` means Better Auth wants a
 * recent sign-in (within the session's `freshAge`, one day) before it lists
 * where else the user is signed in.
 */
export type ActiveSessionsResult =
  { status: "ok"; sessions: ActiveSession[] } | { status: "not-fresh" };

/**
 * The signed-in user's unexpired sessions, this device first and then the
 * newest first. Throws `UnauthorizedError` when nobody is signed in.
 *
 * Better Auth lists only the session user's own sessions, so a request can
 * never see someone else's. Tokens stay on the server: see `ActiveSession`.
 */
export async function listActiveSessions(): Promise<ActiveSessionsResult> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();

  let sessions;
  try {
    sessions = await auth.api.listSessions({ headers: await headers() });
  } catch (error) {
    if (authErrorCode(error) === "SESSION_NOT_FRESH") {
      return { status: "not-fresh" };
    }
    throw error;
  }

  const currentToken = session.session.token;
  return {
    status: "ok",
    sessions: sessions
      .map((item) => ({
        id: item.id,
        userAgent: item.userAgent ?? null,
        createdAt: new Date(item.createdAt),
        updatedAt: new Date(item.updatedAt),
        current: item.token === currentToken,
      }))
      .sort(
        (a, b) =>
          Number(b.current) - Number(a.current) ||
          b.createdAt.getTime() - a.createdAt.getTime(),
      ),
  };
}

/**
 * What `revokeSessionById` did: `revoked`, or why it refused. `current`
 * means the id is this request's own session (signing out does that), and
 * `not-found` that no session of this user has the id.
 */
export type RevokeSessionOutcome =
  "revoked" | "current" | "not-found" | "not-fresh";

/**
 * Ends one of the signed-in user's other sessions: that device is signed
 * out on its next request. Throws `UnauthorizedError` when nobody is signed
 * in.
 *
 * The id is looked up among the user's own sessions (`listSessions`), so an
 * id from another user's session is `not-found` and is never revoked.
 * Better Auth checks the owner again before it deletes the session.
 */
export async function revokeSessionById(
  sessionId: string,
): Promise<RevokeSessionOutcome> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  const requestHeaders = await headers();

  let sessions;
  try {
    sessions = await auth.api.listSessions({ headers: requestHeaders });
  } catch (error) {
    if (authErrorCode(error) === "SESSION_NOT_FRESH") return "not-fresh";
    throw error;
  }

  const target = sessions.find((item) => item.id === sessionId);
  if (!target) return "not-found";
  if (target.token === session.session.token) return "current";

  await auth.api.revokeSession({
    headers: requestHeaders,
    body: { token: target.token },
  });
  return "revoked";
}

/**
 * Ends every session of the signed-in user except this one, so every other
 * device is signed out. Throws `UnauthorizedError` when nobody is signed in.
 */
export async function revokeOtherSessions(): Promise<void> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  await auth.api.revokeOtherSessions({ headers: await headers() });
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
