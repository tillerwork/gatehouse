import { describe, expect, it } from "vitest";
import {
  browserSupportsPasskeys,
  INVALID_PASSKEY_NAME,
  isPasskeyCancelled,
  normalizePasskeyName,
  PASSKEY_NAME_MAX_LENGTH,
  PASSKEY_NAME_MESSAGE,
  passkeyErrorMessage,
  passkeyRelyingParty,
  validatePasskeyName,
} from "./passkey";

describe("passkeyRelyingParty", () => {
  it("uses the host name and origin of BETTER_AUTH_URL", () => {
    expect(passkeyRelyingParty("https://app.example.com/some/path")).toEqual({
      rpID: "app.example.com",
      origin: "https://app.example.com",
    });
  });

  it("keeps the port in the origin but not in the relying party ID", () => {
    expect(passkeyRelyingParty("http://localhost:3000")).toEqual({
      rpID: "localhost",
      origin: "http://localhost:3000",
    });
  });
});

describe("passkey names", () => {
  it("are trimmed", () => {
    expect(normalizePasskeyName("  Work laptop ")).toBe("Work laptop");
    expect(validatePasskeyName("  Work laptop ")).toBeUndefined();
  });

  it(`may have 1 to ${PASSKEY_NAME_MAX_LENGTH} characters`, () => {
    expect(normalizePasskeyName("x")).toBe("x");
    const longest = "x".repeat(PASSKEY_NAME_MAX_LENGTH);
    expect(normalizePasskeyName(longest)).toBe(longest);
  });

  it("may not be empty or too long", () => {
    for (const name of ["", "   ", "x".repeat(PASSKEY_NAME_MAX_LENGTH + 1)]) {
      expect(normalizePasskeyName(name)).toBeNull();
      expect(validatePasskeyName(name)).toBe(PASSKEY_NAME_MESSAGE);
    }
  });
});

describe("browserSupportsPasskeys", () => {
  it("is true when the browser has the WebAuthn API", () => {
    expect(
      browserSupportsPasskeys({ PublicKeyCredential: function Stub() {} }),
    ).toBe(true);
  });

  it("is false without it", () => {
    expect(browserSupportsPasskeys({})).toBe(false);
    expect(browserSupportsPasskeys({ PublicKeyCredential: {} })).toBe(false);
  });
});

describe("isPasskeyCancelled", () => {
  it("recognizes a dialog the user closed or that timed out", () => {
    expect(isPasskeyCancelled({ code: "ERROR_CEREMONY_ABORTED" })).toBe(true);
    expect(isPasskeyCancelled({ code: "AUTH_CANCELLED" })).toBe(true);
    expect(
      isPasskeyCancelled({
        code: "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY",
        message: "The operation either timed out or was not allowed.",
      }),
    ).toBe(true);
    expect(isPasskeyCancelled({ message: "Auth cancelled" })).toBe(true);
  });

  it("does not hide real errors", () => {
    expect(isPasskeyCancelled(null)).toBe(false);
    expect(
      isPasskeyCancelled({
        code: "PASSKEY_NOT_FOUND",
        message: "Passkey not found",
      }),
    ).toBe(false);
    expect(isPasskeyCancelled({ status: 429 })).toBe(false);
  });
});

describe("passkeyErrorMessage", () => {
  it("gives plain advice for errors users can act on", () => {
    expect(passkeyErrorMessage({ code: "SESSION_NOT_FRESH" })).toMatch(
      /sign in again before adding a passkey/,
    );
    expect(passkeyErrorMessage({ code: "PASSKEY_NOT_FOUND" })).toMatch(
      /not on any account here/,
    );
    expect(
      passkeyErrorMessage({
        code: "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED",
      }),
    ).toBe("This passkey is already on your account.");
    expect(passkeyErrorMessage({ code: INVALID_PASSKEY_NAME })).toBe(
      PASSKEY_NAME_MESSAGE,
    );
  });

  it("falls back to the general auth messages", () => {
    expect(
      passkeyErrorMessage({ status: 429, code: "PASSKEY_NOT_FOUND" }),
    ).toBe("Too many attempts. Wait a moment and try again.");
    expect(passkeyErrorMessage({ message: "Something specific" })).toBe(
      "Something specific",
    );
    expect(passkeyErrorMessage(null)).toBe(
      "Something went wrong. Please try again.",
    );
  });
});
