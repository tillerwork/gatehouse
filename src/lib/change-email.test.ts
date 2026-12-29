import { signJWT } from "better-auth/crypto";
import { describe, expect, it } from "vitest";
import {
  CHANGE_EMAIL_CALLBACK_URL,
  PROFILE_SETTINGS_PATH,
  changeEmailErrorMessage,
  changeEmailState,
  isChangeEmailToken,
  validateNewEmail,
  withChangeEmailCallback,
} from "./change-email";

const SECRET = "change-email-unit-test-".padEnd(48, "x");

describe("CHANGE_EMAIL_CALLBACK_URL", () => {
  it("is a relative path to the profile page", () => {
    expect(CHANGE_EMAIL_CALLBACK_URL).toBe("/settings/profile?email=changed");
    expect(CHANGE_EMAIL_CALLBACK_URL.startsWith(PROFILE_SETTINGS_PATH)).toBe(
      true,
    );
  });
});

describe("changeEmailState", () => {
  it.each([
    ["", "none"],
    ["?email=changed", "changed"],
    ["?email=changed&error=TOKEN_EXPIRED", "expired"],
    ["?email=changed&error=INVALID_TOKEN", "invalid"],
    ["?email=changed&error=INVALID_USER", "invalid"],
    ["?error=USER_NOT_FOUND", "invalid"],
    ["?email=something-else", "none"],
  ])("reads %j as %s", (search, state) => {
    expect(changeEmailState(search)).toBe(state);
    expect(changeEmailState(new URLSearchParams(search))).toBe(state);
  });
});

describe("isChangeEmailToken", () => {
  it("is true for a change-email token", async () => {
    const token = await signJWT(
      {
        email: "old@example.test",
        updateTo: "new@example.test",
        requestType: "change-email-verification",
        userId: "user-1",
      },
      SECRET,
      3600,
    );

    expect(isChangeEmailToken(token)).toBe(true);
  });

  it("is false for a sign-up verification token", async () => {
    const token = await signJWT(
      { email: "ada@example.test", userId: "user-1" },
      SECRET,
      3600,
    );

    expect(isChangeEmailToken(token)).toBe(false);
  });

  it.each(["", "not-a-token", "a.b.c", "a.%%%.c", `x.${btoa("[]")}.y`])(
    "is false for the malformed token %j",
    (token) => {
      expect(isChangeEmailToken(token)).toBe(false);
    },
  );
});

describe("withChangeEmailCallback", () => {
  it("replaces the callback and keeps the token", () => {
    const url =
      "http://localhost:3000/api/auth/verify-email?token=abc.def.ghi&callbackURL=%2Felsewhere";

    const link = new URL(withChangeEmailCallback(url));

    expect(link.pathname).toBe("/api/auth/verify-email");
    expect(link.searchParams.get("token")).toBe("abc.def.ghi");
    expect(link.searchParams.get("callbackURL")).toBe(
      CHANGE_EMAIL_CALLBACK_URL,
    );
  });
});

describe("validateNewEmail", () => {
  it("accepts a different valid address", () => {
    expect(
      validateNewEmail("grace@example.test", "ada@example.test"),
    ).toBeUndefined();
  });

  it("asks for an address when empty", () => {
    expect(validateNewEmail("  ", "ada@example.test")).toBe(
      "Enter your email address.",
    );
  });

  it("rejects an invalid address", () => {
    expect(validateNewEmail("grace@", "ada@example.test")).toMatch(
      /valid email/,
    );
  });

  it("rejects the current address in any case", () => {
    expect(validateNewEmail(" ADA@Example.test ", "ada@example.test")).toBe(
      "That is already your email address.",
    );
  });
});

describe("changeEmailErrorMessage", () => {
  it("explains the rate limit", () => {
    expect(changeEmailErrorMessage({ status: 429 })).toMatch(/Too many/);
  });

  it("asks to sign in again when the session is gone", () => {
    expect(changeEmailErrorMessage({ status: 401 })).toMatch(/Sign in again/);
  });

  it("explains the same address", () => {
    expect(
      changeEmailErrorMessage({ status: 400, message: "Email is the same" }),
    ).toBe("That is already your email address.");
  });

  it("falls back to a generic message without echoing the server", () => {
    expect(
      changeEmailErrorMessage({ status: 500, message: "db exploded" }),
    ).toBe("Something went wrong. Please try again.");
    expect(changeEmailErrorMessage(null)).toBe(
      "Something went wrong. Please try again.",
    );
  });
});
