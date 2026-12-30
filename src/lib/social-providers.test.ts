import { describe, expect, it } from "vitest";
import type { Env } from "@/lib/env";
import {
  enabledSocialProviders,
  socialProviderLabels,
  socialProvidersFrom,
} from "@/lib/social-providers";

const baseEnv: Env = {
  BETTER_AUTH_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: "a".repeat(32),
  BETTER_AUTH_TRUSTED_ORIGINS: [],
  DATABASE_URL: "postgres://postgres:postgres@localhost:5432/gatehouse",
  MAIL_PROVIDER: "console",
  E2E_TEST_ENDPOINTS: false,
  BREACHED_PASSWORD_CHECK: true,
};

const withGitHub: Env = {
  ...baseEnv,
  GITHUB_CLIENT_ID: "gh-id",
  GITHUB_CLIENT_SECRET: "gh-secret",
};

const withGoogle: Env = {
  ...baseEnv,
  GOOGLE_CLIENT_ID: "google-id",
  GOOGLE_CLIENT_SECRET: "google-secret",
};

const withBoth: Env = { ...withGitHub, ...withGoogle };

describe("socialProvidersFrom", () => {
  it("configures no provider when no credentials are set", () => {
    expect(socialProvidersFrom(baseEnv)).toEqual({});
  });

  it("configures GitHub from its client id and secret", () => {
    expect(socialProvidersFrom(withGitHub)).toEqual({
      github: { clientId: "gh-id", clientSecret: "gh-secret" },
    });
  });

  it("leaves GitHub off when only one of its credentials is set", () => {
    // `parseEnv` already rejects this; the builder must not half-enable it.
    expect(
      socialProvidersFrom({ ...baseEnv, GITHUB_CLIENT_ID: "gh-id" }),
    ).toEqual({});
    expect(
      socialProvidersFrom({ ...baseEnv, GITHUB_CLIENT_SECRET: "gh-secret" }),
    ).toEqual({});
  });

  it("configures Google from its client id and secret", () => {
    expect(socialProvidersFrom(withGoogle)).toEqual({
      google: { clientId: "google-id", clientSecret: "google-secret" },
    });
  });

  it("leaves Google off when only one of its credentials is set", () => {
    expect(
      socialProvidersFrom({ ...baseEnv, GOOGLE_CLIENT_ID: "google-id" }),
    ).toEqual({});
    expect(
      socialProvidersFrom({
        ...baseEnv,
        GOOGLE_CLIENT_SECRET: "google-secret",
      }),
    ).toEqual({});
  });

  it("configures both providers independently", () => {
    expect(socialProvidersFrom(withBoth)).toEqual({
      github: { clientId: "gh-id", clientSecret: "gh-secret" },
      google: { clientId: "google-id", clientSecret: "google-secret" },
    });
  });
});

describe("enabledSocialProviders", () => {
  it("is empty when nothing is configured", () => {
    expect(enabledSocialProviders(baseEnv)).toEqual([]);
  });

  it("lists GitHub when it is configured", () => {
    expect(enabledSocialProviders(withGitHub)).toEqual(["github"]);
  });

  it("lists Google alone when only Google is configured", () => {
    expect(enabledSocialProviders(withGoogle)).toEqual(["google"]);
  });

  it("lists GitHub before Google when both are configured", () => {
    expect(enabledSocialProviders(withBoth)).toEqual(["github", "google"]);
  });

  it("has a button label for every provider", () => {
    expect(socialProviderLabels).toEqual({
      github: "GitHub",
      google: "Google",
    });
  });
});
