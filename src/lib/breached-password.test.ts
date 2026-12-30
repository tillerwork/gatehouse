import { describe, expect, it } from "vitest";
import { authErrorMessage } from "@/lib/auth-validation";
import {
  isBreachCheckedPath,
  NEW_PASSWORD_FIELDS,
  newPasswordFrom,
  PASSWORD_COMPROMISED,
  PASSWORD_COMPROMISED_MESSAGE,
} from "@/lib/breached-password";
import { changePasswordErrorMessage } from "@/lib/change-password";
import { passwordPolicy } from "@/lib/password-policy";

const GOOD = "a".repeat(passwordPolicy.minLength);

describe("isBreachCheckedPath", () => {
  it("covers sign-up, password reset and password change", () => {
    expect(Object.keys(NEW_PASSWORD_FIELDS).sort()).toEqual([
      "/change-password",
      "/reset-password",
      "/sign-up/email",
    ]);
    for (const path of Object.keys(NEW_PASSWORD_FIELDS)) {
      expect(isBreachCheckedPath(path)).toBe(true);
    }
  });

  it("skips every other path, including the reset link itself", () => {
    for (const path of [
      undefined,
      "/sign-in/email",
      "/reset-password/:token",
      "/request-password-reset",
      "/toString",
      "/constructor",
    ]) {
      expect(isBreachCheckedPath(path)).toBe(false);
    }
  });
});

describe("newPasswordFrom", () => {
  it("reads the field each endpoint uses", () => {
    expect(newPasswordFrom("/sign-up/email", { password: GOOD })).toBe(GOOD);
    expect(newPasswordFrom("/reset-password", { newPassword: GOOD })).toBe(
      GOOD,
    );
    expect(
      newPasswordFrom("/change-password", {
        currentPassword: "old one that is long",
        newPassword: GOOD,
      }),
    ).toBe(GOOD);
  });

  it("never returns the current password of a change", () => {
    expect(
      newPasswordFrom("/change-password", { currentPassword: GOOD }),
    ).toBeUndefined();
  });

  it("skips bodies Better Auth refuses on its own", () => {
    for (const body of [undefined, null, "text", [GOOD], {}, { password: 1 }]) {
      expect(newPasswordFrom("/sign-up/email", body)).toBeUndefined();
    }
    expect(
      newPasswordFrom("/sign-up/email", {
        password: "a".repeat(passwordPolicy.minLength - 1),
      }),
    ).toBeUndefined();
    expect(
      newPasswordFrom("/sign-up/email", {
        password: "a".repeat(passwordPolicy.maxLength + 1),
      }),
    ).toBeUndefined();
  });
});

describe("the message users see", () => {
  const error = {
    status: 400,
    code: PASSWORD_COMPROMISED,
    message: PASSWORD_COMPROMISED_MESSAGE,
  };

  it("is shown as-is by the sign-up, reset and change-password forms", () => {
    expect(authErrorMessage(error)).toBe(PASSWORD_COMPROMISED_MESSAGE);
    expect(changePasswordErrorMessage(error)).toBe(
      PASSWORD_COMPROMISED_MESSAGE,
    );
  });

  it("says what to do", () => {
    expect(PASSWORD_COMPROMISED_MESSAGE).toMatch(/data breach/);
    expect(PASSWORD_COMPROMISED_MESSAGE).toMatch(/Choose a different password/);
  });
});
