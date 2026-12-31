import { eq } from "drizzle-orm";
import { user } from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";
import type { MemoryMailer } from "@/lib/mail/memory";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";
import { nextTestClientIp } from "@/lib/test-client-ip";

/**
 * Test-only. Never import this from app code.
 *
 * The steps most auth tests repeat: sending a request to Better Auth's HTTP
 * handler the way the browser client does, opening an emailed link without
 * following its redirect, reading that link from the memory mailer, reading
 * the session cookie a response sets and saving a verified user.
 */

/** Anything with Better Auth's HTTP handler: the app's `auth` or a test one. */
export type AuthHandler = { handler: (request: Request) => Promise<Response> };

export type AuthRequestOptions = {
  /** Sent as the `cookie` header when not empty. */
  cookie?: string;
  /**
   * The client IP (`x-forwarded-for`). Each request gets a new one by
   * default, so the rate limiter stays out of tests about something else.
   */
  ip?: string;
  /** Extra headers, applied last (they win over the ones above). */
  headers?: HeadersInit;
};

function buildHeaders(
  base: Record<string, string>,
  { cookie, ip, headers }: AuthRequestOptions,
) {
  const result = new Headers(base);
  result.set("x-forwarded-for", ip ?? nextTestClientIp());
  if (cookie) result.set("cookie", cookie);
  new Headers(headers).forEach((value, name) => result.set(name, value));
  return result;
}

export type AuthHttp = ReturnType<typeof authHttp>;

/**
 * Request helpers bound to one auth instance and the app's base URL. Pass a
 * getter because test files usually create `auth` in `beforeAll`:
 * `const http = authHttp(() => auth, BASE_URL)`.
 */
export function authHttp(getAuth: () => AuthHandler, baseURL: string) {
  const url = (path: string) => `${baseURL}/api/auth${path}`;

  return {
    baseURL,

    /** POSTs JSON from the app's own origin, as the browser client does. */
    post(path: string, body: unknown, options: AuthRequestOptions = {}) {
      return getAuth().handler(
        new Request(url(path), {
          method: "POST",
          headers: buildHeaders(
            { "content-type": "application/json", origin: baseURL },
            options,
          ),
          body: JSON.stringify(body),
        }),
      );
    },

    /** GETs an auth endpoint, such as `/get-session`. */
    get(path: string, options: AuthRequestOptions = {}) {
      return getAuth().handler(
        new Request(url(path), { headers: buildHeaders({}, options) }),
      );
    },

    /** Opens a link the way a browser would, without following the redirect. */
    open(link: URL | string, options: AuthRequestOptions = {}) {
      return getAuth().handler(
        new Request(link, {
          redirect: "manual",
          headers: buildHeaders({}, options),
        }),
      );
    },
  };
}

/**
 * The first link in the latest email sent to `email`. Throws a clear error
 * when nothing was sent to that address or the email has no link.
 */
export function linkSentTo(mailer: MemoryMailer, email: string): URL {
  const message = mailer.latest(email);
  if (!message) throw new Error(`no email sent to ${email}`);
  const match = message.text.match(/https?:\/\/\S+/);
  if (!match) throw new Error(`no link in the latest email to ${email}`);
  return new URL(match[0]);
}

/**
 * The sign-in code (a line of 6 digits) in the latest email sent to
 * `email`. Throws a clear error when nothing was sent to that address or
 * the email has no code.
 */
export function codeSentTo(mailer: MemoryMailer, email: string): string {
  const message = mailer.latest(email);
  if (!message) throw new Error(`no email sent to ${email}`);
  const match = message.text.match(/^\d{6}$/m);
  if (!match) throw new Error(`no code in the latest email to ${email}`);
  return match[0];
}

/**
 * The session cookie a response sets, as a `name=value` pair ready for a
 * `cookie` header, or `null` when it sets none (or only clears it).
 */
export function sessionCookieFrom(response: Response): string | null {
  for (const header of response.headers.getSetCookie()) {
    const pair = header.split(";")[0];
    const separator = pair.indexOf("=");
    const name = pair.slice(0, separator);
    const value = pair.slice(separator + 1);
    if (name === SESSION_COOKIE_NAME && value) return pair;
  }
  return null;
}

export type VerifiedUserInput = {
  email: string;
  password: string;
  name?: string;
};

/**
 * Signs up an email/password user through the HTTP handler and marks the
 * email verified in the database (the verification flow has its own tests).
 * The user is not signed in. Returns the user's id and email.
 */
export async function createVerifiedUser(
  http: AuthHttp,
  db: TestDb,
  { email, password, name = "Test Person" }: VerifiedUserInput,
) {
  const response = await http.post("/sign-up/email", {
    name,
    email,
    password,
  });
  if (!response.ok) {
    throw new Error(
      `sign-up for ${email} failed with ${response.status}: ${await response.text()}`,
    );
  }
  const [row] = await db
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.email, email))
    .returning({ id: user.id });
  return { id: row.id, email };
}
