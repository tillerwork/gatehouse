import {
  socialProviderLabels,
  type SocialProvider,
} from "@/lib/social-providers";

/** Better Auth's provider id for email and password accounts. */
export const CREDENTIAL_PROVIDER_ID = "credential";

/** One way of signing in, and whether the user has it linked. */
export type SignInMethod = {
  /** Better Auth's provider id: `credential`, `github`, `google`, ... */
  providerId: string;
  /** What the dashboard calls it, such as "Email and password". */
  label: string;
  linked: boolean;
};

export type SignInMethodsSummary = {
  /** Email and password first, then the social providers in button order. */
  methods: SignInMethod[];
  /** How many of `methods` are linked. */
  linkedCount: number;
};

/**
 * Turns the user's linked accounts into the list the dashboard shows.
 *
 * - Email and password is always listed, because the app always offers it.
 * - Each social provider switched on in `enabledProviders` is listed, linked
 *   or not, so the user can see what else they could connect.
 * - A provider the user has linked stays listed (as linked) even after it is
 *   switched off, and so does a provider this app has no label for, which is
 *   then named by its id. A user should always see every way into their
 *   account.
 *
 * A provider linked more than once is listed once.
 */
export function summarizeSignInMethods(
  accounts: readonly { providerId: string }[],
  enabledProviders: readonly SocialProvider[],
): SignInMethodsSummary {
  const linked = new Set(accounts.map((account) => account.providerId));
  const known: Record<string, string> = {
    [CREDENTIAL_PROVIDER_ID]: "Email and password",
    ...socialProviderLabels,
  };
  const enabled = new Set<string>(enabledProviders);

  const listed = Object.keys(known).filter(
    (providerId) =>
      providerId === CREDENTIAL_PROVIDER_ID ||
      enabled.has(providerId) ||
      linked.has(providerId),
  );
  const unknown = [...linked]
    .filter((providerId) => !(providerId in known))
    .sort();

  const methods = [...listed, ...unknown].map((providerId) => ({
    providerId,
    label: known[providerId] ?? providerId,
    linked: linked.has(providerId),
  }));

  return {
    methods,
    linkedCount: methods.filter((method) => method.linked).length,
  };
}

/** Shown when the user tries to remove the only way they have to sign in. */
export const LAST_SIGN_IN_METHOD_MESSAGE =
  "You can't remove your only sign-in method. Link another one first, so you can still sign in.";

/**
 * Whether the accounts for `providerId` can be removed:
 *
 * - `not-linked` when the user has no account for that provider,
 * - `last-method` when removing them would leave no account at all, which
 *   would lock the user out (a provider linked twice counts as one method),
 * - `allowed` otherwise.
 *
 * Every account row counts, including email and password, because each one
 * is a way to sign in. Better Auth refuses to unlink a user's last account
 * too; this check runs first so the user gets a clear message, and it also
 * covers removing every account of one provider at once.
 */
export function unlinkDecision(
  accounts: readonly { providerId: string }[],
  providerId: string,
): "allowed" | "last-method" | "not-linked" {
  const matching = accounts.filter(
    (account) => account.providerId === providerId,
  ).length;
  if (matching === 0) return "not-linked";
  if (accounts.length - matching < 1) return "last-method";
  return "allowed";
}

/** A sign-in method as the settings page shows it, with what it can do. */
export type ManagedSignInMethod = SignInMethod & {
  /**
   * `link` for a switched-on provider that is not linked, `unlink` for a
   * switched-on provider that is, and `null` for everything else: email and
   * password, and providers that are switched off or unknown.
   */
  action: "link" | "unlink" | null;
  /** For `unlink`: false when it is the user's last sign-in method. */
  canUnlink: boolean;
};

/**
 * `summarizeSignInMethods` plus the Link / Unlink action for each method.
 * Actions are offered only for the social providers in `enabledProviders`:
 * a provider that is switched off can be neither linked nor used.
 */
export function manageSignInMethods(
  accounts: readonly { providerId: string }[],
  enabledProviders: readonly SocialProvider[],
): { methods: ManagedSignInMethod[]; linkedCount: number } {
  const summary = summarizeSignInMethods(accounts, enabledProviders);
  const enabled = new Set<string>(enabledProviders);

  const methods = summary.methods.map((method): ManagedSignInMethod => {
    if (!enabled.has(method.providerId)) {
      return { ...method, action: null, canUnlink: false };
    }
    if (!method.linked) return { ...method, action: "link", canUnlink: false };
    return {
      ...method,
      action: "unlink",
      canUnlink: unlinkDecision(accounts, method.providerId) === "allowed",
    };
  });

  return { methods, linkedCount: summary.linkedCount };
}

/**
 * The message for an `?error=` code Better Auth appends when it sends the
 * user back from a failed link. Codes are not shown verbatim: they come from
 * the URL, so anyone could put text there.
 */
export function linkErrorMessage(code: string | null): string | null {
  if (!code) return null;
  switch (code) {
    case "access_denied":
      return "Linking was cancelled.";
    case "account_already_linked_to_different_user":
      return "That account is already linked to another user.";
    case "email_does_not_match":
      return "That account uses a different email address, so it can't be linked.";
    default:
      return "We couldn't link that account. Please try again.";
  }
}
