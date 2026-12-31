import { isIP } from "node:net";
import type { BetterAuthPlugin } from "better-auth";
import {
  createAuthEndpoint,
  createAuthMiddleware,
  isAPIError,
  sessionMiddleware,
} from "better-auth/api";
import {
  DEVICE_MAX_LENGTH,
  normalizeDetail,
  type RevokedSessions,
  SECURITY_LOG_LIMIT,
  type SecurityEventType,
  type SignInMethod,
} from "@/lib/security-log";
import { describeUserAgent } from "@/lib/user-agent";

/**
 * Records the security activity log (see `security-log.ts`) from Better
 * Auth's hooks, and serves it back to the signed-in user.
 *
 * How an event is found:
 * - `before` hooks note who sends the request (from the session cookie)
 *   and, for a password reset or an email change link, whose account the
 *   token is for, before the endpoint changes anything.
 * - `databaseHooks` note accounts being linked and unlinked, because those
 *   happen inside the OAuth callback and `/unlink-account`.
 * - One `after` hook, which runs once the endpoint has finished (outside any
 *   database transaction), writes what the request did: noted events only
 *   when the request succeeded, a new session on a sign-in path as a
 *   sign-in, and a wrong code on a two-factor path as a failed attempt.
 *
 * Recording never blocks or fails the auth request: every lookup and write
 * is caught, and a failure is logged with the event type and the error
 * message only, never the request body.
 */

/** Better Auth's model name for the table (`security_event` in Postgres). */
export const SECURITY_EVENT_MODEL = "securityEvent";

/** Better Auth's two-factor challenge cookie (`two_factor`, prefixed). */
const TWO_FACTOR_COOKIE = "two_factor";

/** Endpoints that start a session, and the method each one records. */
const SIGN_IN_PATHS: Record<string, SignInMethod | "provider"> = {
  "/sign-in/email": "password",
  "/sign-in/username": "username",
  "/sign-in/social": "provider",
  "/callback/:id": "provider",
  "/magic-link/verify": "magic-link",
  "/sign-in/email-otp": "email-otp",
  "/passkey/verify-authentication": "passkey",
  "/two-factor/verify-totp": "two-factor",
  "/two-factor/verify-backup-code": "backup-code",
};

/** The two-factor code endpoints; a wrong code there is a failed attempt. */
const TWO_FACTOR_VERIFY_PATHS = new Set([
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
]);

/** Better Auth's error codes for a wrong two-factor code. */
const WRONG_CODE_ERRORS = new Set(["INVALID_CODE", "INVALID_BACKUP_CODE"]);

/** Endpoints whose event belongs to the signed-in user who sends them. */
const SIGNED_IN_EVENTS: Record<
  string,
  { type: SecurityEventType; detail?: RevokedSessions }
> = {
  "/sign-out": { type: "sign_out" },
  "/change-password": { type: "password_changed" },
  "/two-factor/disable": { type: "two_factor_disabled" },
  "/two-factor/generate-backup-codes": { type: "backup_codes_generated" },
  "/revoke-session": { type: "session_revoked", detail: "one" },
  "/revoke-other-sessions": { type: "session_revoked", detail: "others" },
  "/revoke-sessions": { type: "session_revoked", detail: "all" },
};

/** Paths whose `before` hook looks up the user behind the session cookie. */
const NEEDS_REQUEST_USER = new Set([
  ...Object.keys(SIGNED_IN_EVENTS),
  ...TWO_FACTOR_VERIFY_PATHS,
]);

const RESET_PASSWORD_PATH = "/reset-password";
const VERIFY_EMAIL_PATH = "/verify-email";
const UNLINK_ACCOUNT_PATH = "/unlink-account";

/** The endpoint that lists the signed-in user's events. */
export const SECURITY_EVENTS_PATH = "/security-events";

/** One event as `/security-events` returns it. */
export type SecurityEventRow = {
  id: string;
  type: string;
  detail: string | null;
  ipAddress: string | null;
  device: string | null;
  createdAt: Date;
};

type PendingEvent = {
  userId: string;
  type: SecurityEventType;
  detail?: string | null;
  /** For `account_linked`: only kept when the user has another account too. */
  onlyIfMoreAccounts?: boolean;
};

type RequestUser = { id: string; twoFactorEnabled: boolean };

/** What the hooks of one request learned, keyed by its `ctx.context`. */
type RequestState = {
  user: RequestUser | null;
  pending: PendingEvent[];
  emailChange?: { userId: string; newEmail: string };
};

const requestStates = new WeakMap<object, RequestState>();

function stateOf(context: object): RequestState {
  let state = requestStates.get(context);
  if (!state) {
    state = { user: null, pending: [] };
    requestStates.set(context, state);
  }
  return state;
}

/** A hook or endpoint context, as far as these hooks need it. */
type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

function logFailure(what: string, error: unknown) {
  console.error(
    `[security-log] could not ${what}:`,
    error instanceof Error ? error.message : "unknown error",
  );
}

/**
 * The client IP of a request: `x-forwarded-for` when it holds exactly one
 * valid address, as Better Auth reads it by default (a chain could be
 * spoofed, see `rate-limit.ts`), else `null`.
 */
export function requestIp(headers: Headers | undefined | null): string | null {
  const value = headers?.get("x-forwarded-for")?.trim();
  if (!value || value.includes(",")) return null;
  return isIP(value) ? value : null;
}

/** The short device summary stored for a user agent, or `null`. */
export function deviceSummary(
  userAgent: string | null | undefined,
): string | null {
  if (!userAgent?.trim()) return null;
  return describeUserAgent(userAgent).label.slice(0, DEVICE_MAX_LENGTH);
}

/** The user behind the request's session cookie, if it is a live session. */
async function sessionCookieUser(
  ctx: HookContext,
): Promise<RequestUser | null> {
  const token = await ctx.getSignedCookie(
    ctx.context.authCookies.sessionToken.name,
    ctx.context.secret,
  );
  if (!token) return null;
  const found = await ctx.context.internalAdapter.findSession(token);
  if (!found || new Date(found.session.expiresAt) <= new Date()) return null;
  return {
    id: found.user.id,
    twoFactorEnabled: found.user.twoFactorEnabled === true,
  };
}

/** The user a pending two-factor challenge cookie belongs to, if any. */
async function twoFactorChallengeUserId(
  ctx: HookContext,
): Promise<string | null> {
  const cookie = ctx.context.createAuthCookie(TWO_FACTOR_COOKIE);
  const identifier = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
  if (!identifier) return null;
  const verification =
    await ctx.context.internalAdapter.findVerificationValue(identifier);
  return verification?.value ?? null;
}

/**
 * The user id and new address in a change-email link's token, read without
 * checking the signature (Better Auth checks it when it handles the link;
 * this only decides what to look at afterwards).
 */
function changeEmailClaims(
  token: unknown,
): { userId: string; newEmail: string } | null {
  if (typeof token !== "string") return null;
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as { userId?: unknown; updateTo?: unknown };
    if (typeof json.userId !== "string" || typeof json.updateTo !== "string") {
      return null;
    }
    return { userId: json.userId, newEmail: json.updateTo.toLowerCase() };
  } catch {
    return null;
  }
}

/**
 * Whether the endpoint failed: an error status, or a redirect that carries
 * an `error` (Better Auth reports failed links and callbacks that way).
 */
function requestFailed(returned: unknown): boolean {
  if (isAPIError(returned)) {
    const status = Number(returned.statusCode);
    if (status >= 400) return true;
    const location = new Headers(returned.headers).get("location") ?? "";
    return /[?&]error=/.test(location);
  }
  if (returned instanceof Response) return returned.status >= 400;
  return false;
}

/** The `code` of a Better Auth error the endpoint returned, if any. */
function returnedErrorCode(returned: unknown): string | undefined {
  if (!isAPIError(returned)) return undefined;
  const code = (returned.body as { code?: unknown } | undefined)?.code;
  return typeof code === "string" ? code : undefined;
}

/** Notes who sends the request and whose token it carries. */
const noteRequest = createAuthMiddleware(async (ctx) => {
  try {
    const state = stateOf(ctx.context);
    if (NEEDS_REQUEST_USER.has(ctx.path)) {
      state.user = await sessionCookieUser(ctx);
    }
    if (ctx.path === RESET_PASSWORD_PATH) {
      const body = ctx.body as { token?: unknown } | undefined;
      const token = body?.token ?? ctx.query?.token;
      if (typeof token === "string" && token) {
        const verification =
          await ctx.context.internalAdapter.findVerificationValue(
            `reset-password:${token}`,
          );
        if (verification?.value) {
          state.pending.push({
            userId: verification.value,
            type: "password_reset",
          });
        }
      }
    }
    if (ctx.path === VERIFY_EMAIL_PATH) {
      const claims = changeEmailClaims(ctx.query?.token);
      if (claims) state.emailChange = claims;
    }
  } catch (error) {
    logFailure(`read the request for ${ctx.path}`, error);
  }
});

/** The events this request produced, in the order they happened. */
async function eventsOf(ctx: HookContext): Promise<PendingEvent[]> {
  const state = requestStates.get(ctx.context);
  const returned = ctx.context.returned;
  const failed = requestFailed(returned);
  const events: PendingEvent[] = [];
  const user = state?.user ?? null;

  if (TWO_FACTOR_VERIFY_PATHS.has(ctx.path) && failed) {
    if (WRONG_CODE_ERRORS.has(returnedErrorCode(returned) ?? "")) {
      const userId = user?.id ?? (await twoFactorChallengeUserId(ctx));
      if (userId) events.push({ userId, type: "two_factor_failed" });
    }
    return events;
  }
  if (failed) return events;

  if (state) events.push(...state.pending);

  const signedIn = SIGNED_IN_EVENTS[ctx.path];
  if (signedIn && user) {
    events.push({ userId: user.id, ...signedIn });
  }

  // A signed-in user who confirms their first code turns two-factor on; the
  // new session Better Auth makes for them then is not a sign-in.
  const enablingTwoFactor =
    ctx.path === "/two-factor/verify-totp" &&
    user !== null &&
    !user.twoFactorEnabled;
  if (enablingTwoFactor) {
    events.push({ userId: user.id, type: "two_factor_enabled" });
  }

  const method = SIGN_IN_PATHS[ctx.path];
  const newSession = ctx.context.newSession;
  const signingIn =
    method !== undefined &&
    newSession &&
    !(TWO_FACTOR_VERIFY_PATHS.has(ctx.path) && user !== null);
  if (signingIn) {
    const provider =
      ctx.path === "/callback/:id"
        ? ctx.params?.id
        : (ctx.body as { provider?: unknown } | undefined)?.provider;
    events.push({
      userId: newSession.user.id,
      type: "sign_in",
      detail: method === "provider" ? normalizeDetail(provider) : method,
    });
  }

  if (ctx.path === VERIFY_EMAIL_PATH && state?.emailChange) {
    const { userId, newEmail } = state.emailChange;
    const changed = await ctx.context.internalAdapter.findUserById(userId);
    if (changed?.email.toLowerCase() === newEmail) {
      events.push({ userId, type: "email_changed" });
    }
  }

  return events;
}

/** Writes this request's events. Never throws. */
const recordEvents = createAuthMiddleware(async (ctx) => {
  let events: PendingEvent[];
  try {
    events = await eventsOf(ctx);
  } catch (error) {
    logFailure(`work out the events of ${ctx.path}`, error);
    return;
  }
  if (events.length === 0) return;

  // From the request itself, not the new session: Better Auth fills in a
  // placeholder address for sessions in development and tests.
  const ipAddress = requestIp(ctx.headers);
  const device = deviceSummary(ctx.headers?.get("user-agent"));

  for (const event of events) {
    try {
      if (event.onlyIfMoreAccounts) {
        const accounts = await ctx.context.internalAdapter.findAccounts(
          event.userId,
        );
        if (accounts.length < 2) continue;
      }
      await ctx.context.adapter.create({
        model: SECURITY_EVENT_MODEL,
        data: {
          userId: event.userId,
          type: event.type,
          detail: normalizeDetail(event.detail),
          ipAddress,
          device,
          createdAt: new Date(),
        },
      });
    } catch (error) {
      logFailure(`record a ${event.type} event`, error);
    }
  }
});

/** The account a database hook saw, as far as these hooks need it. */
type AccountRow = { userId: string; providerId: string };

/** The context a database hook runs in: the endpoint's, or none. */
type DatabaseHookContext = { path?: string; context: object } | null;

function noteAccount(
  ctx: DatabaseHookContext,
  account: AccountRow,
  type: "account_linked" | "account_unlinked",
) {
  if (!ctx || account.providerId === "credential") return;
  if (type === "account_unlinked" && ctx.path !== UNLINK_ACCOUNT_PATH) return;
  stateOf(ctx.context).pending.push({
    userId: account.userId,
    type,
    detail: account.providerId,
    onlyIfMoreAccounts: type === "account_linked",
  });
}

/**
 * The app plugin. `createAuth` in `auth.ts` installs it after the other
 * plugins (before `nextCookies`), so its `after` hook sees the final result,
 * for example after the two-factor plugin has turned a password sign-in into
 * a code challenge.
 *
 * `GET /security-events` returns the signed-in user's last
 * `SECURITY_LOG_LIMIT` events, newest first; the session decides whose, so
 * nobody can read another user's log. Signed-out requests get 401.
 */
export function securityLogPlugin() {
  return {
    id: "gatehouse-security-log",
    schema: {
      securityEvent: {
        fields: {
          userId: {
            type: "string",
            required: true,
            references: { model: "user", field: "id", onDelete: "cascade" },
            index: true,
          },
          type: { type: "string", required: true },
          detail: { type: "string", required: false },
          ipAddress: { type: "string", required: false },
          device: { type: "string", required: false },
          createdAt: { type: "date", required: true },
        },
      },
    },
    init() {
      return {
        options: {
          databaseHooks: {
            account: {
              create: {
                async after(account: AccountRow, ctx: DatabaseHookContext) {
                  noteAccount(ctx, account, "account_linked");
                },
              },
              delete: {
                async after(account: AccountRow, ctx: DatabaseHookContext) {
                  noteAccount(ctx, account, "account_unlinked");
                },
              },
            },
          },
        },
      };
    },
    hooks: {
      before: [
        {
          matcher: (ctx) =>
            NEEDS_REQUEST_USER.has(ctx.path ?? "") ||
            ctx.path === RESET_PASSWORD_PATH ||
            ctx.path === VERIFY_EMAIL_PATH,
          handler: noteRequest,
        },
      ],
      after: [{ matcher: () => true, handler: recordEvents }],
    },
    endpoints: {
      listSecurityEvents: createAuthEndpoint(
        SECURITY_EVENTS_PATH,
        { method: "GET", use: [sessionMiddleware] },
        async (ctx) => {
          const rows = await ctx.context.adapter.findMany<SecurityEventRow>({
            model: SECURITY_EVENT_MODEL,
            where: [{ field: "userId", value: ctx.context.session.user.id }],
            sortBy: { field: "createdAt", direction: "desc" },
            limit: SECURITY_LOG_LIMIT,
          });
          return ctx.json(
            rows.map(({ id, type, detail, ipAddress, device, createdAt }) => ({
              id,
              type,
              detail: detail ?? null,
              ipAddress: ipAddress ?? null,
              device: device ?? null,
              createdAt: new Date(createdAt),
            })),
          );
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
