import { describe, expect, it } from "vitest";
import {
  CREDENTIAL_PROVIDER_ID,
  linkErrorMessage,
  manageSignInMethods,
  summarizeSignInMethods,
  unlinkDecision,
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

describe("unlinkDecision", () => {
  it("allows unlinking when another method is left", () => {
    expect(unlinkDecision(accounts("credential", "github"), "github")).toBe(
      "allowed",
    );
    expect(unlinkDecision(accounts("google", "github"), "google")).toBe(
      "allowed",
    );
  });

  it("refuses the last remaining method", () => {
    expect(unlinkDecision(accounts("github"), "github")).toBe("last-method");
    expect(unlinkDecision(accounts("credential"), "credential")).toBe(
      "last-method",
    );
  });

  it("refuses when every account belongs to the one provider", () => {
    expect(unlinkDecision(accounts("github", "github"), "github")).toBe(
      "last-method",
    );
  });

  it("reports a provider that is not linked", () => {
    expect(unlinkDecision(accounts("credential"), "github")).toBe("not-linked");
    expect(unlinkDecision([], "github")).toBe("not-linked");
  });
});

describe("manageSignInMethods", () => {
  const actions = (
    linked: readonly string[],
    enabled: Parameters<typeof manageSignInMethods>[1],
  ) =>
    manageSignInMethods(accounts(...linked), enabled).methods.map(
      ({ providerId, linked, action, canUnlink }) => ({
        providerId,
        linked,
        action,
        canUnlink,
      }),
    );

  it("offers Link for each switched-on provider that is not linked", () => {
    expect(actions(["credential"], ["github", "google"])).toEqual([
      {
        providerId: "credential",
        linked: true,
        action: null,
        canUnlink: false,
      },
      { providerId: "github", linked: false, action: "link", canUnlink: false },
      { providerId: "google", linked: false, action: "link", canUnlink: false },
    ]);
  });

  it("offers Unlink for linked providers while another method is left", () => {
    expect(actions(["credential", "github"], ["github", "google"])).toEqual([
      {
        providerId: "credential",
        linked: true,
        action: null,
        canUnlink: false,
      },
      { providerId: "github", linked: true, action: "unlink", canUnlink: true },
      { providerId: "google", linked: false, action: "link", canUnlink: false },
    ]);
  });

  it("blocks Unlink on the last remaining method", () => {
    expect(actions(["google"], ["github", "google"])).toEqual([
      {
        providerId: "credential",
        linked: false,
        action: null,
        canUnlink: false,
      },
      { providerId: "github", linked: false, action: "link", canUnlink: false },
      {
        providerId: "google",
        linked: true,
        action: "unlink",
        canUnlink: false,
      },
    ]);
  });

  it("offers no actions for providers that are switched off", () => {
    expect(actions(["credential", "github"], [])).toEqual([
      {
        providerId: "credential",
        linked: true,
        action: null,
        canUnlink: false,
      },
      { providerId: "github", linked: true, action: null, canUnlink: false },
    ]);
  });

  it("offers no actions for providers this app does not know", () => {
    expect(actions(["credential", "twitter"], ["github"])).toContainEqual({
      providerId: "twitter",
      linked: true,
      action: null,
      canUnlink: false,
    });
  });

  it("counts linked methods like the dashboard does", () => {
    expect(
      manageSignInMethods(accounts("credential", "google"), [
        "github",
        "google",
      ]).linkedCount,
    ).toBe(2);
  });
});

describe("linkErrorMessage", () => {
  it("is null without an error code", () => {
    expect(linkErrorMessage(null)).toBeNull();
    expect(linkErrorMessage("")).toBeNull();
  });

  it.each([
    ["access_denied", "Linking was cancelled."],
    [
      "account_already_linked_to_different_user",
      "That account is already linked to another user.",
    ],
    [
      "email_does_not_match",
      "That account uses a different email address, so it can't be linked.",
    ],
  ])("explains %s", (code, message) => {
    expect(linkErrorMessage(code)).toBe(message);
  });

  it("never echoes an unknown code from the URL", () => {
    expect(linkErrorMessage("<script>alert(1)</script>")).toBe(
      "We couldn't link that account. Please try again.",
    );
  });
});
