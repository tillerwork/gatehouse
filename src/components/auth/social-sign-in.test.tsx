import { isValidElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const connection = vi.fn(async () => {});
vi.mock("next/server", () => ({ connection: () => connection() }));

function stubEnv(github: boolean, google = false) {
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_SECRET", "social-sign-in-test-".padEnd(48, "x"));
  vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");
  vi.stubEnv("GITHUB_CLIENT_ID", github ? "gh-id" : "");
  vi.stubEnv("GITHUB_CLIENT_SECRET", github ? "gh-secret" : "");
  vi.stubEnv("GOOGLE_CLIENT_ID", google ? "google-id" : "");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", google ? "google-secret" : "");
}

/** Loads the component fresh, so `env` is parsed from the stubbed values. */
async function loadComponent() {
  vi.resetModules();
  const { SocialSignIn } = await import("./social-sign-in");
  const { SocialSignInButtons } = await import("./social-sign-in-buttons");
  return { SocialSignIn, SocialSignInButtons };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("SocialSignIn", () => {
  it("renders nothing when no provider is configured", async () => {
    stubEnv(false);
    const { SocialSignIn } = await loadComponent();

    expect(await SocialSignIn()).toBeNull();
  });

  it("renders the GitHub button when GitHub is configured", async () => {
    stubEnv(true);
    const { SocialSignIn, SocialSignInButtons } = await loadComponent();

    const element = await SocialSignIn();

    expect(isValidElement(element)).toBe(true);
    expect(element?.type).toBe(SocialSignInButtons);
    expect(element?.props).toEqual({ providers: ["github"] });
  });

  it("renders only the Google button when only Google is configured", async () => {
    stubEnv(false, true);
    const { SocialSignIn, SocialSignInButtons } = await loadComponent();

    const element = await SocialSignIn();

    expect(element?.type).toBe(SocialSignInButtons);
    expect(element?.props).toEqual({ providers: ["google"] });
  });

  it("renders Google next to GitHub when both are configured", async () => {
    stubEnv(true, true);
    const { SocialSignIn } = await loadComponent();

    const element = await SocialSignIn();

    expect(element?.props).toEqual({ providers: ["github", "google"] });
  });

  it("waits for a request before reading env, so it is not fixed at build time", async () => {
    stubEnv(true);
    const { SocialSignIn } = await loadComponent();

    await SocialSignIn();

    expect(connection).toHaveBeenCalledTimes(1);
  });

  it("never passes credentials to the client component", async () => {
    stubEnv(true, true);
    const { SocialSignIn } = await loadComponent();

    const element = await SocialSignIn();

    const props = JSON.stringify(element?.props);
    expect(props).not.toContain("gh-id");
    expect(props).not.toContain("gh-secret");
    expect(props).not.toContain("google-id");
    expect(props).not.toContain("google-secret");
  });
});
