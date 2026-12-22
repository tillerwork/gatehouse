import type { Env } from "@/lib/env";

/**
 * The OAuth providers this app can offer, with the name shown on their
 * "Continue with ..." button. A provider is only switched on when its client
 * id and secret are both set (see `socialProvidersFrom`).
 *
 * Pure and free of server-only imports, so the client buttons can import the
 * labels and type from here.
 */
export const socialProviderLabels = {
  github: "GitHub",
  google: "Google",
} as const;

export type SocialProvider = keyof typeof socialProviderLabels;

type SocialProviderCredentials = { clientId: string; clientSecret: string };

/**
 * Builds Better Auth's `socialProviders` option from the validated env.
 * A provider appears only when both of its credentials are set; otherwise it
 * is left out, so its sign-in endpoint answers 404 and no button is shown.
 */
export function socialProvidersFrom(
  values: Env,
): Partial<Record<SocialProvider, SocialProviderCredentials>> {
  const providers: Partial<Record<SocialProvider, SocialProviderCredentials>> =
    {};
  if (values.GITHUB_CLIENT_ID && values.GITHUB_CLIENT_SECRET) {
    providers.github = {
      clientId: values.GITHUB_CLIENT_ID,
      clientSecret: values.GITHUB_CLIENT_SECRET,
    };
  }
  if (values.GOOGLE_CLIENT_ID && values.GOOGLE_CLIENT_SECRET) {
    providers.google = {
      clientId: values.GOOGLE_CLIENT_ID,
      clientSecret: values.GOOGLE_CLIENT_SECRET,
    };
  }
  return providers;
}

/** The providers that are switched on, in button order. */
export function enabledSocialProviders(values: Env): SocialProvider[] {
  const configured = socialProvidersFrom(values);
  return (Object.keys(socialProviderLabels) as SocialProvider[]).filter(
    (provider) => configured[provider] !== undefined,
  );
}
