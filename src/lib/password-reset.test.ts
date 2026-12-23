import { describe, expect, it } from "vitest";
import {
  FORGOT_PASSWORD_PATH,
  RESET_PASSWORD_PATH,
  RESET_PASSWORD_TOKEN_TTL_SECONDS,
  resetPasswordState,
  withResetPasswordCallback,
} from "./password-reset";

describe("password reset constants", () => {
  it("uses the two pages and a one-hour link", () => {
    expect(FORGOT_PASSWORD_PATH).toBe("/forgot-password");
    expect(RESET_PASSWORD_PATH).toBe("/reset-password");
    expect(RESET_PASSWORD_TOKEN_TTL_SECONDS).toBe(3600);
  });
});

describe("resetPasswordState", () => {
  it("is ready with the token from the query", () => {
    expect(resetPasswordState("?token=abc123")).toEqual({
      state: "ready",
      token: "abc123",
    });
    expect(resetPasswordState(new URLSearchParams({ token: "t" }))).toEqual({
      state: "ready",
      token: "t",
    });
  });

  it("is invalid when Better Auth reports an error, even with a token", () => {
    expect(resetPasswordState("?error=INVALID_TOKEN")).toEqual({
      state: "invalid",
    });
    expect(resetPasswordState("?token=abc&error=INVALID_TOKEN")).toEqual({
      state: "invalid",
    });
  });

  it("is invalid with no token or a blank one", () => {
    expect(resetPasswordState("")).toEqual({ state: "invalid" });
    expect(resetPasswordState("?token=")).toEqual({ state: "invalid" });
    expect(resetPasswordState("?token=%20%20")).toEqual({ state: "invalid" });
  });
});

describe("withResetPasswordCallback", () => {
  const base = "http://localhost:3000/api/auth/reset-password/tok123";

  it("sets the callback to the reset page", () => {
    const link = new URL(withResetPasswordCallback(`${base}?callbackURL=`));

    expect(link.searchParams.get("callbackURL")).toBe(RESET_PASSWORD_PATH);
    expect(link.pathname).toBe("/api/auth/reset-password/tok123");
  });

  it("replaces a callback the client chose, including another site", () => {
    const link = new URL(
      withResetPasswordCallback(
        `${base}?callbackURL=${encodeURIComponent("https://evil.example/x")}`,
      ),
    );

    expect(link.searchParams.getAll("callbackURL")).toEqual([
      RESET_PASSWORD_PATH,
    ]);
    expect(link.origin).toBe("http://localhost:3000");
  });
});
