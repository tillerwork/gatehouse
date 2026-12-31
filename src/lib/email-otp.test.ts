import { describe, expect, it } from "vitest";
import {
  EMAIL_OTP_DISABLED_PATHS,
  EMAIL_OTP_SEND_PATH,
  EMAIL_OTP_SIGN_IN_PATH,
  INVALID_CODE_FORMAT_MESSAGE,
  emailOtpErrorMessage,
  needsNewEmailOtp,
  normalizeEmailOtp,
  validateEmailOtp,
} from "./email-otp";
import { emailOtpPluginOptions } from "./email-otp-plugin";

describe("normalizeEmailOtp", () => {
  it("drops the spaces and dashes people add when copying a code", () => {
    expect(normalizeEmailOtp(" 123 456 ")).toBe("123456");
    expect(normalizeEmailOtp("123-456")).toBe("123456");
    expect(normalizeEmailOtp("123456")).toBe("123456");
  });
});

describe("validateEmailOtp", () => {
  it.each(["123456", "123 456", "123-456", " 000000 "])(
    "accepts %j",
    (code) => {
      expect(validateEmailOtp(code)).toBeUndefined();
    },
  );

  it.each(["", "12345", "1234567", "abcdef", "12345a", "١٢٣٤٥٦"])(
    "refuses %j",
    (code) => {
      expect(validateEmailOtp(code)).toBe(INVALID_CODE_FORMAT_MESSAGE);
    },
  );

  it("asks for the 6-digit code", () => {
    expect(INVALID_CODE_FORMAT_MESSAGE).toBe(
      "Enter the 6-digit code from the email.",
    );
  });
});

describe("emailOtpErrorMessage", () => {
  it.each([
    ["INVALID_OTP", "That code is not right. Check the email and try again."],
    ["OTP_EXPIRED", "That code has expired. Ask for a new one."],
    ["TOO_MANY_ATTEMPTS", "Too many wrong codes. Ask for a new one."],
    ["TWO_FACTOR_REQUIRED", expect.stringContaining("two-factor")],
    ["BANNED_USER", expect.stringContaining("suspended")],
  ])("explains %s", (code, message) => {
    expect(emailOtpErrorMessage({ status: 400, code })).toEqual(message);
  });

  it("leaves other errors to the generic message", () => {
    expect(emailOtpErrorMessage({ status: 429 })).toBeNull();
    expect(emailOtpErrorMessage({ code: "SOMETHING_ELSE" })).toBeNull();
    expect(emailOtpErrorMessage(null)).toBeNull();
  });

  it("never shows the server's message", () => {
    expect(
      emailOtpErrorMessage({
        code: "INVALID_OTP",
        message: "<b>Invalid OTP</b>",
      }),
    ).not.toContain("<b>");
  });
});

describe("needsNewEmailOtp", () => {
  it("is true only when the code can no longer work", () => {
    expect(needsNewEmailOtp({ code: "OTP_EXPIRED" })).toBe(true);
    expect(needsNewEmailOtp({ code: "TOO_MANY_ATTEMPTS" })).toBe(true);
    expect(needsNewEmailOtp({ code: "INVALID_OTP" })).toBe(false);
    expect(needsNewEmailOtp(null)).toBe(false);
  });
});

describe("email OTP paths", () => {
  it("keeps the two sign-in endpoints and turns off every other use", () => {
    expect(EMAIL_OTP_SEND_PATH).toBe("/email-otp/send-verification-otp");
    expect(EMAIL_OTP_SIGN_IN_PATH).toBe("/sign-in/email-otp");
    expect(EMAIL_OTP_DISABLED_PATHS).not.toContain(EMAIL_OTP_SEND_PATH);
    expect(EMAIL_OTP_DISABLED_PATHS).not.toContain(EMAIL_OTP_SIGN_IN_PATH);
    expect(EMAIL_OTP_DISABLED_PATHS).toEqual(
      expect.arrayContaining([
        "/email-otp/verify-email",
        "/email-otp/reset-password",
        "/email-otp/change-email",
      ]),
    );
  });
});

describe("emailOtpPluginOptions", () => {
  function setup() {
    const sent: { subject: string; kind: string }[] = [];
    const options = emailOtpPluginOptions({
      baseURL: "http://localhost:3000",
      appName: "Gatehouse",
      sendEmail: (message, kind) =>
        sent.push({ subject: message.subject, kind }),
    });
    return { options, sent };
  }

  function contextFor(user: Record<string, unknown> | null) {
    return {
      context: {
        internalAdapter: {
          findUserByEmail: async () => (user ? { user } : null),
        },
      },
    } as never;
  }

  const ada = { id: "u1", email: "ada@example.test", name: "Ada" };

  it("sends only sign-in codes", async () => {
    const { options, sent } = setup();

    for (const type of ["email-verification", "forget-password"] as const) {
      await options.sendVerificationOTP(
        { email: ada.email, otp: "123456", type },
        contextFor(ada),
      );
    }

    expect(sent).toEqual([]);
  });

  it("sends nothing without the endpoint context", async () => {
    const { options, sent } = setup();

    await options.sendVerificationOTP({
      email: ada.email,
      otp: "123456",
      type: "sign-in",
    });

    expect(sent).toEqual([]);
  });

  it("sends the code, the note for two-factor accounts, or nothing for banned ones", async () => {
    const { options, sent } = setup();
    const send = (user: Record<string, unknown>) =>
      options.sendVerificationOTP(
        { email: ada.email, otp: "123456", type: "sign-in" },
        contextFor(user),
      );

    await send(ada);
    await send({ ...ada, twoFactorEnabled: true });
    await send({ ...ada, banned: true });

    expect(sent).toEqual([
      { subject: "Your Gatehouse sign-in code", kind: "sign-in code" },
      {
        subject: "Sign in to Gatehouse with your password",
        kind: "sign-in code unavailable",
      },
    ]);
  });
});
