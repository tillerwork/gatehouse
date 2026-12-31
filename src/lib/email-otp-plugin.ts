import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import type { emailOTP } from "better-auth/plugins";
import {
  EMAIL_OTP_ALLOWED_ATTEMPTS,
  EMAIL_OTP_INVALID_TYPE,
  EMAIL_OTP_LENGTH,
  EMAIL_OTP_SEND_PATH,
  EMAIL_OTP_SIGN_IN_PATH,
  EMAIL_OTP_SIGN_IN_TYPE,
  EMAIL_OTP_TTL_SECONDS,
  EMAIL_OTP_TWO_FACTOR_REQUIRED,
} from "@/lib/email-otp";
import { isBanned } from "@/lib/magic-link-plugin";
import {
  signInCodeEmail,
  signInCodeUnavailableEmail,
} from "@/lib/mail/templates";
import type { MailMessage } from "@/lib/mail/types";

type EmailOtpOptions = Parameters<typeof emailOTP>[0];

/** The user fields the email code rules read (from the 2FA and admin plugins). */
type EmailOtpUser = {
  id: string;
  email: string;
  name: string;
  twoFactorEnabled?: boolean | null;
  banned?: boolean | null;
  banExpires?: Date | string | null;
};

/** What the plugin needs from `auth.ts` to send its emails. */
export type EmailOtpPluginDeps = {
  /** The app's origin; the "sign in with your password" email links to it. */
  baseURL: string;
  appName: string;
  /**
   * Sends an email without awaiting it and logs a failure with `kind` and
   * `about` only (see `sendInBackground` in `auth.ts`).
   */
  sendEmail: (message: MailMessage, kind: string, about: string) => void;
};

/**
 * The options for Better Auth's `emailOTP` plugin:
 *
 * - Codes sign in existing accounts only (`disableSignUp`); new accounts are
 *   made through sign-up (with email verification) or GitHub/Google.
 * - Codes have `EMAIL_OTP_LENGTH` digits, last `EMAIL_OTP_TTL_SECONDS`, work
 *   once and allow `EMAIL_OTP_ALLOWED_ATTEMPTS` wrong tries before they are
 *   deleted. Only a hash is stored (`storeOTP: "hashed"`), and asking again
 *   replaces the old code (`resendStrategy: "rotate"`).
 * - Email verification stays on links (`overrideDefaultEmailVerification`
 *   and `sendVerificationOnSignUp` off); the other code types are refused
 *   by `emailOtpGuardPlugin` and their endpoints are disabled in `auth.ts`.
 * - `sendVerificationOTP` runs only for an address that has an account
 *   (Better Auth answers `{ success: true }` either way and, with sign-up
 *   off, sends nothing for an unknown address). It emails the code only to
 *   an account that may use one: banned accounts get nothing, and accounts
 *   with two-factor authentication get `signInCodeUnavailableEmail`
 *   instead. The answer is the same in every case.
 *
 * Emails go through `sendEmail` without being awaited, like the other auth
 * emails, so a real account is not measurably slower to answer.
 */
export function emailOtpPluginOptions(
  deps: EmailOtpPluginDeps,
): EmailOtpOptions {
  const { baseURL, appName, sendEmail } = deps;

  return {
    otpLength: EMAIL_OTP_LENGTH,
    expiresIn: EMAIL_OTP_TTL_SECONDS,
    allowedAttempts: EMAIL_OTP_ALLOWED_ATTEMPTS,
    disableSignUp: true,
    storeOTP: "hashed",
    resendStrategy: "rotate",
    sendVerificationOnSignUp: false,
    overrideDefaultEmailVerification: false,
    async sendVerificationOTP({ email, otp, type }, ctx) {
      // The guard refuses other types first; this is a second line.
      if (type !== EMAIL_OTP_SIGN_IN_TYPE) return;
      // Without the endpoint context there is no way to look the account up,
      // so nothing is sent.
      const found = await ctx?.context.internalAdapter.findUserByEmail(email);
      const user = found?.user as EmailOtpUser | undefined;
      if (!user || isBanned(user)) return;

      if (user.twoFactorEnabled) {
        const message = signInCodeUnavailableEmail({
          to: user.email,
          name: user.name,
          appName,
          signInUrl: new URL("/sign-in", baseURL).toString(),
        });
        sendEmail(message, "sign-in code unavailable", `user ${user.id}`);
        return;
      }

      const message = signInCodeEmail({
        to: user.email,
        name: user.name,
        code: otp,
        appName,
        expiresInSeconds: EMAIL_OTP_TTL_SECONDS,
      });
      sendEmail(message, "sign-in code", `user ${user.id}`);
    },
  };
}

/**
 * A Better Auth `before` hook for `/email-otp/send-verification-otp`: only
 * sign-in codes may be asked for (400 `INVALID_OTP_TYPE` otherwise). The
 * plugin also offers codes for email verification and password reset,
 * which the app does with links instead.
 */
export const onlySignInCodes = createAuthMiddleware(async (ctx) => {
  const body = ctx.body as Record<string, unknown> | undefined;
  if (body?.type === EMAIL_OTP_SIGN_IN_TYPE) return;
  throw new APIError("BAD_REQUEST", {
    code: EMAIL_OTP_INVALID_TYPE,
    message: "Only sign-in codes can be sent.",
  });
});

/**
 * A small app plugin for email codes:
 *
 * - Its `before` hook (`onlySignInCodes`) refuses any code type but
 *   `sign-in` when a code is asked for.
 * - It checks the account again when a correct code is entered, just before
 *   Better Auth creates the session. A code sent before the account turned
 *   on two-factor authentication must not sign it in: Better Auth's
 *   two-factor step only runs for password sign-ins, so a code would skip
 *   the second factor. Such a sign-in answers 403 `TWO_FACTOR_REQUIRED` and
 *   no session is created. (The code is used up by then.)
 *
 * Banned accounts are refused by the `admin` plugin's own session check
 * (403 `BANNED_USER`), which covers every sign-in path.
 */
export function emailOtpGuardPlugin() {
  return {
    id: "gatehouse-email-otp-guard",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === EMAIL_OTP_SEND_PATH,
          handler: onlySignInCodes,
        },
      ],
    },
    init() {
      return {
        options: {
          databaseHooks: {
            session: {
              create: {
                async before(session, ctx) {
                  if (ctx?.path !== EMAIL_OTP_SIGN_IN_PATH) return;
                  const user = (await ctx.context.internalAdapter.findUserById(
                    session.userId,
                  )) as EmailOtpUser | null;
                  if (!user?.twoFactorEnabled) return;
                  throw new APIError("FORBIDDEN", {
                    code: EMAIL_OTP_TWO_FACTOR_REQUIRED,
                    message:
                      "This account uses two-factor authentication. Sign in with your password and code.",
                  });
                },
              },
            },
          },
        },
      };
    },
  } satisfies BetterAuthPlugin;
}
