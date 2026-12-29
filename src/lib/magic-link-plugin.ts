import type { BetterAuthPlugin } from "better-auth";
import type { magicLink } from "better-auth/plugins";
import {
  magicLinkEmail,
  magicLinkUnavailableEmail,
} from "@/lib/mail/templates";
import type { MailMessage } from "@/lib/mail/types";
import {
  MAGIC_LINK_ERROR_PATH,
  MAGIC_LINK_TOKEN_TTL_SECONDS,
  MAGIC_LINK_TWO_FACTOR_REQUIRED,
  MAGIC_LINK_VERIFY_PATH,
  withMagicLinkCallbacks,
} from "@/lib/magic-link";

type MagicLinkOptions = Parameters<typeof magicLink>[0];

/** The user fields the magic link rules read (from the 2FA and admin plugins). */
type MagicLinkUser = {
  id: string;
  email: string;
  name: string;
  twoFactorEnabled?: boolean | null;
  banned?: boolean | null;
  banExpires?: Date | string | null;
};

/** What the plugin needs from `auth.ts` to send its emails. */
export type MagicLinkPluginDeps = {
  /** The app's origin; the "sign in with your password" email links to it. */
  baseURL: string;
  appName: string;
  /**
   * Sends an email without awaiting it and logs a failure with `kind` and
   * `about` only (see `sendInBackground` in `auth.ts`).
   */
  sendEmail: (message: MailMessage, kind: string, about: string) => void;
};

/** True while a ban is in force (the admin plugin lifts expired bans). */
export function isBanned(user: MagicLinkUser, now = Date.now()): boolean {
  if (!user.banned) return false;
  if (!user.banExpires) return true;
  return new Date(user.banExpires).getTime() > now;
}

/**
 * The options for Better Auth's `magicLink` plugin:
 *
 * - Links sign in existing accounts only (`disableSignUp`); new accounts are
 *   made through sign-up (with email verification) or GitHub/Google.
 * - Links last `MAGIC_LINK_TOKEN_TTL_SECONDS` and work once. Only a hash of
 *   the token is stored (`storeToken: "hashed"`).
 * - `sendMagicLink` runs after Better Auth has already decided to answer
 *   `{ status: true }`, so the answer never says whether the address has an
 *   account. It emails a link only to an account that may use one: unknown
 *   addresses and banned accounts get nothing, and accounts with two-factor
 *   authentication get `magicLinkUnavailableEmail` instead of a link.
 * - The link's redirects are pinned by `withMagicLinkCallbacks`.
 *
 * Emails go through `sendEmail` without being awaited, like the other auth
 * emails, so a real account is not measurably slower to answer.
 */
export function magicLinkPluginOptions(
  deps: MagicLinkPluginDeps,
): MagicLinkOptions {
  const { baseURL, appName, sendEmail } = deps;

  return {
    expiresIn: MAGIC_LINK_TOKEN_TTL_SECONDS,
    disableSignUp: true,
    storeToken: "hashed",
    async sendMagicLink({ email, url }, ctx) {
      // Without the endpoint context there is no way to look the account up,
      // so nothing is sent.
      const found = await ctx?.context.internalAdapter.findUserByEmail(email);
      const user = found?.user as MagicLinkUser | undefined;
      if (!user || isBanned(user)) return;

      if (user.twoFactorEnabled) {
        const message = magicLinkUnavailableEmail({
          to: user.email,
          name: user.name,
          appName,
          signInUrl: new URL("/sign-in", baseURL).toString(),
        });
        sendEmail(message, "magic link unavailable", `user ${user.id}`);
        return;
      }

      const message = magicLinkEmail({
        to: user.email,
        name: user.name,
        url: withMagicLinkCallbacks(url),
        appName,
        expiresInSeconds: MAGIC_LINK_TOKEN_TTL_SECONDS,
      });
      sendEmail(message, "magic link", `user ${user.id}`);
    },
  };
}

/**
 * A small app plugin that checks the account again when a sign-in link is
 * opened, just before Better Auth creates the session. A link sent before
 * the account turned on two-factor authentication, or before it was banned,
 * must not sign it in: Better Auth's two-factor step only runs for
 * password sign-ins, so a link would skip the code. Such a link redirects
 * to the sign-in page with `error=TWO_FACTOR_REQUIRED` or
 * `error=BANNED_USER`, and no session is created.
 *
 * It must come before the `admin` plugin in `createAuth`, so a banned
 * account gets this redirect instead of the admin plugin's bare 403.
 */
export function magicLinkGuardPlugin() {
  return {
    id: "gatehouse-magic-link-guard",
    init() {
      return {
        options: {
          databaseHooks: {
            session: {
              create: {
                async before(session, ctx) {
                  if (ctx?.path !== MAGIC_LINK_VERIFY_PATH) return;
                  const user = (await ctx.context.internalAdapter.findUserById(
                    session.userId,
                  )) as MagicLinkUser | null;
                  if (!user) return;
                  const error = user.twoFactorEnabled
                    ? MAGIC_LINK_TWO_FACTOR_REQUIRED
                    : isBanned(user)
                      ? "BANNED_USER"
                      : null;
                  if (!error) return;
                  const target = new URL(
                    MAGIC_LINK_ERROR_PATH,
                    ctx.context.baseURL,
                  );
                  target.searchParams.set("error", error);
                  throw ctx.redirect(target.toString());
                },
              },
            },
          },
        },
      };
    },
  } satisfies BetterAuthPlugin;
}
