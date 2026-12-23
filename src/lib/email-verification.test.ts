import { describe, expect, it } from "vitest";
import {
  VERIFY_EMAIL_CALLBACK_URL,
  verifyEmailState,
  withVerifyEmailCallback,
} from "./email-verification";

describe("verifyEmailState", () => {
  it("is pending with no query", () => {
    expect(verifyEmailState("")).toBe("pending");
    expect(verifyEmailState("?other=1")).toBe("pending");
  });

  it("is verified on the success callback", () => {
    expect(verifyEmailState("?status=verified")).toBe("verified");
    expect(
      verifyEmailState(
        new URLSearchParams(VERIFY_EMAIL_CALLBACK_URL.split("?")[1]),
      ),
    ).toBe("verified");
  });

  it("is expired for TOKEN_EXPIRED, even with status=verified", () => {
    expect(verifyEmailState("?status=verified&error=TOKEN_EXPIRED")).toBe(
      "expired",
    );
  });

  it("is invalid for any other error, even with status=verified", () => {
    expect(verifyEmailState("?status=verified&error=INVALID_TOKEN")).toBe(
      "invalid",
    );
    expect(verifyEmailState("?error=USER_NOT_FOUND")).toBe("invalid");
  });
});

describe("withVerifyEmailCallback", () => {
  it("replaces the callbackURL and keeps the token", () => {
    const link = withVerifyEmailCallback(
      "http://localhost:3000/api/auth/verify-email?token=abc.def.ghi&callbackURL=%2F",
    );
    const url = new URL(link);

    expect(url.origin).toBe("http://localhost:3000");
    expect(url.pathname).toBe("/api/auth/verify-email");
    expect(url.searchParams.get("token")).toBe("abc.def.ghi");
    expect(url.searchParams.get("callbackURL")).toBe(VERIFY_EMAIL_CALLBACK_URL);
  });

  it("overrides an external callbackURL", () => {
    const link = withVerifyEmailCallback(
      "http://localhost:3000/api/auth/verify-email?token=t&callbackURL=https%3A%2F%2Fevil.example",
    );

    expect(new URL(link).searchParams.get("callbackURL")).toBe(
      "/verify-email?status=verified",
    );
  });
});
