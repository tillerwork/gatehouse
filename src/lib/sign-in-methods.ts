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
