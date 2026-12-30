import { describe, expect, it } from "vitest";
import { passkeyLabel, passkeyPluginOptions } from "./passkey-plugin";

describe("passkeyPluginOptions", () => {
  it("pins the relying party and origin to BETTER_AUTH_URL", () => {
    const options = passkeyPluginOptions({
      baseURL: "https://app.example.com",
      appName: "Gatehouse",
    });

    expect(options).toMatchObject({
      rpID: "app.example.com",
      rpName: "Gatehouse",
      origin: "https://app.example.com",
    });
  });

  it("requires the authenticator to verify the user", () => {
    const options = passkeyPluginOptions({
      baseURL: "http://localhost:3000",
      appName: "Gatehouse",
    });

    expect(options.authenticatorSelection).toEqual({
      residentKey: "preferred",
      userVerification: "required",
    });
  });

  it("keeps Better Auth's default of a signed-in session for registration", () => {
    const options = passkeyPluginOptions({
      baseURL: "http://localhost:3000",
      appName: "Gatehouse",
    });

    expect(options.registration?.requireSession).not.toBe(false);
  });
});

describe("passkeyLabel", () => {
  it("prefers the name the user gave", () => {
    expect(
      passkeyLabel({
        name: " Work laptop ",
        aaguid: "08987058-cadc-4b81-b6e1-30de50dcbe96",
      }),
    ).toBe("Work laptop");
  });

  it("falls back to a known authenticator, then to 'Passkey'", () => {
    expect(
      passkeyLabel({
        name: null,
        aaguid: "08987058-cadc-4b81-b6e1-30de50dcbe96",
      }),
    ).toBe("Windows Hello");
    expect(
      passkeyLabel({
        name: "",
        aaguid: "00000000-0000-0000-0000-000000000000",
      }),
    ).toBe("Passkey");
    expect(passkeyLabel({})).toBe("Passkey");
  });
});
