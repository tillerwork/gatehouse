import { describe, expect, it } from "vitest";
import {
  INVALID_CREDENTIALS_MESSAGE,
  RESERVED_USERNAMES,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  isInvalidCredentials,
  isValidUsername,
  normalizeUsername,
  signInIdentifier,
  usernameErrorMessage,
  validateUsername,
} from "./username";

describe("normalizeUsername", () => {
  it("trims and lower-cases", () => {
    expect(normalizeUsername("  Ada.Lovelace_1 ")).toBe("ada.lovelace_1");
  });
});

describe("validateUsername", () => {
  it.each([
    "ada",
    "Ada_Lovelace",
    "ada.lovelace",
    "a1b",
    "123",
    "a".repeat(USERNAME_MAX_LENGTH),
    " padded ",
  ])("accepts %j", (username) => {
    expect(validateUsername(username)).toBeUndefined();
    expect(isValidUsername(username)).toBe(true);
  });

  it("asks for a username when empty", () => {
    expect(validateUsername("   ")).toBe("Enter a username.");
  });

  it("holds the length to the limits", () => {
    expect(validateUsername("a".repeat(USERNAME_MIN_LENGTH - 1))).toBe(
      `Use at least ${USERNAME_MIN_LENGTH} characters.`,
    );
    expect(validateUsername("a".repeat(USERNAME_MAX_LENGTH + 1))).toBe(
      `Use at most ${USERNAME_MAX_LENGTH} characters.`,
    );
  });

  it.each([
    "ada lovelace",
    "ada-lovelace",
    "ada@example.com",
    ".ada",
    "ada.",
    "_ada",
    "ada_",
    "ada..l",
    "adé",
    "ада",
    "ada/l",
  ])("refuses the characters in %j", (username) => {
    expect(validateUsername(username)).toMatch(/^Use only letters/);
    expect(isValidUsername(username)).toBe(false);
  });

  it("refuses every reserved name, whatever the case", () => {
    expect(RESERVED_USERNAMES.has("admin")).toBe(true);
    expect(RESERVED_USERNAMES.has("support")).toBe(true);
    for (const name of RESERVED_USERNAMES) {
      expect(name).toBe(normalizeUsername(name));
      if (name.length < USERNAME_MIN_LENGTH) continue;
      expect(validateUsername(name.toUpperCase())).toBe(
        "That username is reserved. Try another.",
      );
    }
  });
});

describe("signInIdentifier", () => {
  it("reads anything with an @ as an email", () => {
    expect(signInIdentifier(" person@example.com ")).toEqual({
      kind: "email",
      email: "person@example.com",
    });
  });

  it("reads anything else as a username", () => {
    expect(signInIdentifier(" Ada_L ")).toEqual({
      kind: "username",
      username: "Ada_L",
    });
  });
});

describe("usernameErrorMessage", () => {
  it("explains a taken name", () => {
    expect(
      usernameErrorMessage({ status: 400, code: "USERNAME_IS_ALREADY_TAKEN" }),
    ).toBe("That username is taken. Try another.");
  });

  it("shows the server's reason for a name that breaks the rules", () => {
    expect(
      usernameErrorMessage({
        status: 400,
        code: "INVALID_USERNAME",
        message: "That username is reserved. Try another.",
      }),
    ).toBe("That username is reserved. Try another.");
  });

  it("handles rate limits, ended sessions and anything else", () => {
    expect(usernameErrorMessage({ status: 429 })).toMatch(/Too many/);
    expect(usernameErrorMessage({ status: 401 })).toMatch(/session has ended/);
    expect(usernameErrorMessage({ status: 500, message: "boom" })).toBe(
      "Something went wrong. Please try again.",
    );
    expect(usernameErrorMessage(null)).toBe(
      "Something went wrong. Please try again.",
    );
  });
});

describe("isInvalidCredentials", () => {
  it("is true for a wrong email or username and password", () => {
    expect(isInvalidCredentials({ code: "INVALID_EMAIL_OR_PASSWORD" })).toBe(
      true,
    );
    expect(isInvalidCredentials({ code: "INVALID_USERNAME_OR_PASSWORD" })).toBe(
      true,
    );
    expect(INVALID_CREDENTIALS_MESSAGE).toBe(
      "Invalid email, username or password",
    );
  });

  it("is false for other errors", () => {
    expect(isInvalidCredentials({ code: "EMAIL_NOT_VERIFIED" })).toBe(false);
    expect(isInvalidCredentials({ status: 429 })).toBe(false);
    expect(isInvalidCredentials(null)).toBe(false);
  });
});
