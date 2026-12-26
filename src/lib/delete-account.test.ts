import { describe, expect, it } from "vitest";
import {
  ACCOUNT_DELETED_PATH,
  PASSWORD_REQUIRED_TO_DELETE_ACCOUNT,
  deleteAccountErrorMessage,
  emailConfirmationMatches,
} from "./delete-account";

describe("emailConfirmationMatches", () => {
  it("matches the account's email, ignoring case and outer spaces", () => {
    expect(
      emailConfirmationMatches("ada@example.test", "ada@example.test"),
    ).toBe(true);
    expect(
      emailConfirmationMatches("  Ada@Example.TEST ", "ada@example.test"),
    ).toBe(true);
  });

  it("does not match another address, a part of it or nothing", () => {
    expect(
      emailConfirmationMatches("grace@example.test", "ada@example.test"),
    ).toBe(false);
    expect(emailConfirmationMatches("ada@example", "ada@example.test")).toBe(
      false,
    );
    expect(emailConfirmationMatches("", "ada@example.test")).toBe(false);
    expect(emailConfirmationMatches("   ", "")).toBe(false);
  });
});

describe("deleteAccountErrorMessage", () => {
  it("explains each refusal from Better Auth", () => {
    expect(
      deleteAccountErrorMessage({ code: PASSWORD_REQUIRED_TO_DELETE_ACCOUNT }),
    ).toBe("Enter your password to delete your account.");
    expect(deleteAccountErrorMessage({ code: "INVALID_PASSWORD" })).toBe(
      "That password is not right.",
    );
    expect(deleteAccountErrorMessage({ code: "SESSION_EXPIRED" })).toBe(
      "For your security, sign out and sign in again before deleting your account.",
    );
    expect(
      deleteAccountErrorMessage({ code: "CREDENTIAL_ACCOUNT_NOT_FOUND" }),
    ).toBe("Your account has no password. Leave the password empty.");
  });

  it("falls back to the general auth messages", () => {
    expect(deleteAccountErrorMessage({ status: 429 })).toBe(
      "Too many attempts. Wait a moment and try again.",
    );
    expect(deleteAccountErrorMessage(null)).toBe(
      "Something went wrong. Please try again.",
    );
  });
});

it("sends the user home once the account is gone", () => {
  expect(ACCOUNT_DELETED_PATH).toBe("/");
});
