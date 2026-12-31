import { describe, expect, it } from "vitest";
import {
  BACKUP_CODE_COUNT,
  TWO_FACTOR_CHALLENGE_TTL_SECONDS,
  TWO_FACTOR_PATH,
  formatTotpSecret,
  isTwoFactorRedirect,
  isTwoFactorSignInExpired,
  normalizeTotpCode,
  totpSecretFromURI,
  twoFactorErrorMessage,
  twoFactorPageURL,
  twoFactorPluginOptions,
  validateBackupCode,
  validateTotpCode,
} from "./two-factor";

describe("twoFactorPluginOptions", () => {
  it("names the app, keeps codes encrypted and limits the code step to 10 minutes", () => {
    expect(twoFactorPluginOptions("Gatehouse")).toEqual({
      issuer: "Gatehouse",
      twoFactorCookieMaxAge: 600,
      totpOptions: { digits: 6 },
      backupCodeOptions: { amount: 10, storeBackupCodes: "encrypted" },
    });
    expect(TWO_FACTOR_CHALLENGE_TTL_SECONDS).toBe(600);
    expect(BACKUP_CODE_COUNT).toBe(10);
  });
});

describe("twoFactorPageURL", () => {
  it("keeps a safe callbackURL", () => {
    expect(twoFactorPageURL("/settings?tab=2")).toBe(
      "/two-factor?callbackURL=%2Fsettings%3Ftab%3D2",
    );
  });

  it("drops a missing or unsafe callbackURL", () => {
    expect(twoFactorPageURL(null)).toBe(TWO_FACTOR_PATH);
    expect(twoFactorPageURL("https://evil.example")).toBe(TWO_FACTOR_PATH);
    expect(twoFactorPageURL("//evil.example")).toBe(TWO_FACTOR_PATH);
  });

  it("keeps addAccount=1 for a user adding another account", () => {
    expect(twoFactorPageURL("/settings", { addAccount: true })).toBe(
      "/two-factor?callbackURL=%2Fsettings&addAccount=1",
    );
    expect(twoFactorPageURL(null, { addAccount: true })).toBe(
      "/two-factor?addAccount=1",
    );
    expect(twoFactorPageURL(null, { addAccount: false })).toBe(TWO_FACTOR_PATH);
  });
});

describe("isTwoFactorRedirect", () => {
  it("is true only for Better Auth's 2FA answer", () => {
    expect(
      isTwoFactorRedirect({ twoFactorRedirect: true, twoFactorMethods: [] }),
    ).toBe(true);
    expect(isTwoFactorRedirect({ token: "abc", user: {} })).toBe(false);
    expect(isTwoFactorRedirect({ twoFactorRedirect: "true" })).toBe(false);
    expect(isTwoFactorRedirect(null)).toBe(false);
    expect(isTwoFactorRedirect(undefined)).toBe(false);
  });
});

describe("totpSecretFromURI", () => {
  it("reads the base32 secret", () => {
    expect(
      totpSecretFromURI(
        "otpauth://totp/Gatehouse:ada%40example.test?secret=JBSWY3DPEHPK3PXP&issuer=Gatehouse",
      ),
    ).toBe("JBSWY3DPEHPK3PXP");
  });

  it("returns null for anything else", () => {
    expect(totpSecretFromURI("https://example.test/?secret=ABC")).toBeNull();
    expect(totpSecretFromURI("otpauth://totp/Gatehouse")).toBeNull();
    expect(totpSecretFromURI("not a url")).toBeNull();
  });
});

describe("formatTotpSecret", () => {
  it("groups the secret in fours", () => {
    expect(formatTotpSecret("JBSWY3DPEHPK3PXP")).toBe("JBSW Y3DP EHPK 3PXP");
    expect(formatTotpSecret("ABCDEF")).toBe("ABCD EF");
  });
});

describe("validateTotpCode", () => {
  it("accepts six digits, with or without spaces", () => {
    expect(validateTotpCode("123456")).toBeUndefined();
    expect(validateTotpCode("123 456")).toBeUndefined();
    expect(normalizeTotpCode(" 123-456 ")).toBe("123456");
  });

  it("asks for a code when empty", () => {
    expect(validateTotpCode("  ")).toBe(
      "Enter the code from your authenticator app.",
    );
  });

  it("rejects anything that is not six digits", () => {
    for (const code of ["12345", "1234567", "12345a", "abcdef"]) {
      expect(validateTotpCode(code), code).toBe(
        "Enter the 6-digit code from your authenticator app.",
      );
    }
  });
});

describe("validateBackupCode", () => {
  it("only checks that something was entered", () => {
    expect(validateBackupCode("abcde-12345")).toBeUndefined();
    expect(validateBackupCode(" ")).toBe("Enter one of your backup codes.");
  });
});

describe("twoFactorErrorMessage", () => {
  it("explains the 2FA error codes", () => {
    expect(twoFactorErrorMessage({ code: "INVALID_CODE", status: 401 })).toBe(
      "That code is not right. Check your app and try again.",
    );
    expect(twoFactorErrorMessage({ code: "INVALID_BACKUP_CODE" })).toMatch(
      /already been used/,
    );
    expect(
      twoFactorErrorMessage({ code: "INVALID_TWO_FACTOR_COOKIE" }),
    ).toMatch(/sign-in has expired/);
    expect(
      twoFactorErrorMessage({
        code: "ACCOUNT_TEMPORARILY_LOCKED",
        status: 429,
      }),
    ).toMatch(/locked/);
    expect(twoFactorErrorMessage({ code: "INVALID_PASSWORD" })).toBe(
      "That password is not right.",
    );
    expect(twoFactorErrorMessage({ code: "SESSION_NOT_FRESH" })).toMatch(
      /sign in again/,
    );
  });

  it("falls back to the general auth messages", () => {
    expect(twoFactorErrorMessage({ status: 429 })).toBe(
      "Too many attempts. Wait a moment and try again.",
    );
    expect(twoFactorErrorMessage(null)).toBe(
      "Something went wrong. Please try again.",
    );
  });
});

describe("isTwoFactorSignInExpired", () => {
  it("is true when the user must sign in again", () => {
    expect(
      isTwoFactorSignInExpired({ code: "INVALID_TWO_FACTOR_COOKIE" }),
    ).toBe(true);
    expect(
      isTwoFactorSignInExpired({ code: "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE" }),
    ).toBe(true);
    expect(isTwoFactorSignInExpired({ code: "INVALID_CODE" })).toBe(false);
    expect(isTwoFactorSignInExpired(null)).toBe(false);
  });
});
