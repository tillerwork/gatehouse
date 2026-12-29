import { describe, expect, it } from "vitest";
import { hasErrors } from "./auth-validation";
import {
  REVOKE_OTHER_SESSIONS_BY_DEFAULT,
  changePasswordErrorMessage,
  changePasswordSuccessMessage,
  validateChangePassword,
} from "./change-password";
import { passwordPolicy } from "./password-policy";

const CURRENT = "correct horse battery staple";
const NEW = "a brand new passphrase";

describe("validateChangePassword", () => {
  it("accepts a current password and a matching new one", () => {
    const errors = validateChangePassword({
      currentPassword: CURRENT,
      newPassword: NEW,
      confirmPassword: NEW,
    });

    expect(hasErrors(errors)).toBe(false);
  });

  it("asks for every field when the form is empty", () => {
    expect(
      validateChangePassword({
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
      }),
    ).toEqual({
      currentPassword: "Enter your current password.",
      newPassword: "Enter a password.",
      confirmPassword: "Enter your new password again.",
    });
  });

  it("uses the same length rules as sign-up for the new password", () => {
    const short = "x".repeat(passwordPolicy.minLength - 1);
    const long = "x".repeat(passwordPolicy.maxLength + 1);

    expect(
      validateChangePassword({
        currentPassword: CURRENT,
        newPassword: short,
        confirmPassword: short,
      }).newPassword,
    ).toBe(`Use at least ${passwordPolicy.minLength} characters.`);
    expect(
      validateChangePassword({
        currentPassword: CURRENT,
        newPassword: long,
        confirmPassword: long,
      }).newPassword,
    ).toBe(`Use at most ${passwordPolicy.maxLength} characters.`);
  });

  it("does not check the current password's length", () => {
    // Older passwords may predate the rules; the server decides if it is right.
    const errors = validateChangePassword({
      currentPassword: "short",
      newPassword: NEW,
      confirmPassword: NEW,
    });

    expect(errors.currentPassword).toBeUndefined();
  });

  it("refuses a new password equal to the current one", () => {
    expect(
      validateChangePassword({
        currentPassword: CURRENT,
        newPassword: CURRENT,
        confirmPassword: CURRENT,
      }).newPassword,
    ).toBe("Choose a password different from your current one.");
  });

  it("refuses a confirmation that does not match", () => {
    expect(
      validateChangePassword({
        currentPassword: CURRENT,
        newPassword: NEW,
        confirmPassword: `${NEW}!`,
      }).confirmPassword,
    ).toBe("Passwords do not match.");
  });
});

describe("changePasswordErrorMessage", () => {
  it("explains a wrong current password", () => {
    expect(
      changePasswordErrorMessage({
        status: 400,
        code: "INVALID_PASSWORD",
        message: "Invalid password",
      }),
    ).toBe("Your current password is not right.");
  });

  it("points an account without a password to the reset flow", () => {
    expect(
      changePasswordErrorMessage({
        status: 400,
        code: "CREDENTIAL_ACCOUNT_NOT_FOUND",
      }),
    ).toMatch(/Forgot your password\?/);
  });

  it("says to wait when rate limited", () => {
    expect(changePasswordErrorMessage({ status: 429 })).toBe(
      "Too many attempts. Wait a moment and try again.",
    );
  });

  it("falls back to Better Auth's message, then a generic one", () => {
    expect(
      changePasswordErrorMessage({
        status: 400,
        message: "Password too short",
      }),
    ).toBe("Password too short");
    expect(changePasswordErrorMessage(null)).toBe(
      "Something went wrong. Please try again.",
    );
  });
});

describe("change password defaults", () => {
  it("signs out other devices unless the user opts out", () => {
    expect(REVOKE_OTHER_SESSIONS_BY_DEFAULT).toBe(true);
  });

  it("says whether other devices were signed out", () => {
    expect(changePasswordSuccessMessage(true)).toMatch(/every other device/);
    expect(changePasswordSuccessMessage(false)).toBe(
      "Your password has been changed.",
    );
  });
});
