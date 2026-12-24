import { describe, expect, it } from "vitest";
import {
  CREDENTIAL_PROVIDER_ID,
  summarizeSignInMethods,
} from "./sign-in-methods";

const accounts = (...providerIds: string[]) =>
  providerIds.map((providerId) => ({ providerId }));

describe("summarizeSignInMethods", () => {
  it("always lists email and password, even with no providers on", () => {
    expect(summarizeSignInMethods([], [])).toEqual({
      methods: [
        {
          providerId: CREDENTIAL_PROVIDER_ID,
          label: "Email and password",
          linked: false,
        },
      ],
      linkedCount: 0,
    });
  });

  it("marks email and password linked for a credential account", () => {
    const { methods, linkedCount } = summarizeSignInMethods(
      accounts("credential"),
      [],
    );

    expect(methods).toEqual([
      { providerId: "credential", label: "Email and password", linked: true },
    ]);
    expect(linkedCount).toBe(1);
  });

  it("lists every enabled provider, linked or not, in button order", () => {
    const { methods, linkedCount } = summarizeSignInMethods(
      accounts("google"),
      ["google", "github"],
    );

    expect(methods).toEqual([
      { providerId: "credential", label: "Email and password", linked: false },
      { providerId: "github", label: "GitHub", linked: false },
      { providerId: "google", label: "Google", linked: true },
    ]);
    expect(linkedCount).toBe(1);
  });

  it("hides a provider that is switched off and not linked", () => {
    const { methods } = summarizeSignInMethods(accounts("credential"), [
      "github",
    ]);

    expect(methods.map((method) => method.providerId)).toEqual([
      "credential",
      "github",
    ]);
  });

  it("keeps a linked provider listed after it is switched off", () => {
    const { methods, linkedCount } = summarizeSignInMethods(
      accounts("credential", "github"),
      [],
    );

    expect(methods).toContainEqual({
      providerId: "github",
      label: "GitHub",
      linked: true,
    });
    expect(linkedCount).toBe(2);
  });

  it("names an unknown linked provider by its id, after the known ones", () => {
    const { methods } = summarizeSignInMethods(
      accounts("zeta", "credential", "acme"),
      ["github"],
    );

    expect(methods).toEqual([
      { providerId: "credential", label: "Email and password", linked: true },
      { providerId: "github", label: "GitHub", linked: false },
      { providerId: "acme", label: "acme", linked: true },
      { providerId: "zeta", label: "zeta", linked: true },
    ]);
  });

  it("lists a provider linked twice only once", () => {
    const { methods, linkedCount } = summarizeSignInMethods(
      accounts("github", "github"),
      ["github"],
    );

    expect(
      methods.filter((method) => method.providerId === "github"),
    ).toHaveLength(1);
    expect(linkedCount).toBe(1);
  });

  it("counts every linked method", () => {
    const { linkedCount, methods } = summarizeSignInMethods(
      accounts("credential", "github", "google"),
      ["github", "google"],
    );

    expect(linkedCount).toBe(3);
    expect(methods.every((method) => method.linked)).toBe(true);
  });
});
