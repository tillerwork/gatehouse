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
  DATABASE_URL: "postgres://postgres:postgres@localhost:5432/gatehouse",
};

const withGitHub: Env = {
  ...baseEnv,
  GITHUB_CLIENT_ID: "gh-id",
  GITHUB_CLIENT_SECRET: "gh-secret",
};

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
});

describe("enabledSocialProviders", () => {
  it("is empty when nothing is configured", () => {
    expect(enabledSocialProviders(baseEnv)).toEqual([]);
  });

  it("lists GitHub when it is configured", () => {
    expect(enabledSocialProviders(withGitHub)).toEqual(["github"]);
  });

  it("has a button label for every provider", () => {
    expect(socialProviderLabels).toEqual({ github: "GitHub" });
  });
});
