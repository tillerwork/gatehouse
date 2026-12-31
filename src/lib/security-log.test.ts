import { describe, expect, it } from "vitest";
import {
  DETAIL_MAX_LENGTH,
  isSecurityEventType,
  isWarningEvent,
  normalizeDetail,
  providerName,
  SECURITY_EVENT_TYPES,
  securityEventLabel,
  toSecurityActivityRows,
} from "@/lib/security-log";

describe("isSecurityEventType", () => {
  it("accepts every known type and nothing else", () => {
    for (const type of SECURITY_EVENT_TYPES) {
      expect(isSecurityEventType(type)).toBe(true);
    }
    expect(isSecurityEventType("deleted_everything")).toBe(false);
    expect(isSecurityEventType(undefined)).toBe(false);
    expect(isSecurityEventType(3)).toBe(false);
  });
});

describe("normalizeDetail", () => {
  it("keeps short lower-case identifiers", () => {
    expect(normalizeDetail("password")).toBe("password");
    expect(normalizeDetail("magic-link")).toBe("magic-link");
    expect(normalizeDetail("github")).toBe("github");
  });

  it("drops anything that could be free text or a secret", () => {
    expect(normalizeDetail("correct horse battery staple")).toBeNull();
    expect(normalizeDetail("ada@example.test")).toBeNull();
    expect(normalizeDetail("GitHub")).toBeNull();
    expect(normalizeDetail("x".repeat(DETAIL_MAX_LENGTH + 1))).toBeNull();
    expect(normalizeDetail("")).toBeNull();
    expect(normalizeDetail(null)).toBeNull();
    expect(normalizeDetail(42)).toBeNull();
  });
});

describe("providerName", () => {
  it("names known providers and shows others as they are", () => {
    expect(providerName("github")).toBe("GitHub");
    expect(providerName("google")).toBe("Google");
    expect(providerName("gitlab")).toBe("gitlab");
    expect(providerName(null)).toBe("A sign-in method");
  });
});

describe("securityEventLabel", () => {
  it.each([
    ["sign_in", "password", "Signed in with email and password"],
    ["sign_in", "username", "Signed in with username and password"],
    ["sign_in", "magic-link", "Signed in with an email link"],
    ["sign_in", "email-otp", "Signed in with an emailed code"],
    ["sign_in", "passkey", "Signed in with a passkey"],
    ["sign_in", "two-factor", "Signed in with password and authenticator code"],
    ["sign_in", "backup-code", "Signed in with password and backup code"],
    ["sign_in", "github", "Signed in with GitHub"],
    ["sign_in", null, "Signed in"],
    ["sign_out", null, "Signed out"],
    ["two_factor_failed", null, "Wrong two-factor code entered"],
    ["password_changed", null, "Password changed"],
    ["password_reset", null, "Password reset with an email link"],
    ["email_changed", null, "Email address changed"],
    ["two_factor_enabled", null, "Two-factor authentication turned on"],
    ["two_factor_disabled", null, "Two-factor authentication turned off"],
    ["backup_codes_generated", null, "New backup codes made"],
    ["session_revoked", "one", "Signed out another device"],
    ["session_revoked", "others", "Signed out all other devices"],
    ["session_revoked", "all", "Signed out everywhere"],
    ["session_revoked", null, "Signed out a device"],
    ["account_linked", "github", "GitHub linked"],
    ["account_unlinked", "google", "Google unlinked"],
  ] as const)("%s (%s) reads %j", (type, detail, label) => {
    expect(securityEventLabel(type, detail)).toBe(label);
  });

  it("has a label for every type", () => {
    for (const type of SECURITY_EVENT_TYPES) {
      expect(securityEventLabel(type, null)).toMatch(/\S/);
    }
  });
});

describe("toSecurityActivityRows", () => {
  it("turns events into rows, in the order given", () => {
    const rows = toSecurityActivityRows([
      {
        id: "b",
        type: "two_factor_failed",
        detail: null,
        ipAddress: "203.0.113.7",
        device: "Firefox on Windows",
        createdAt: new Date("2026-12-30T14:00:00Z"),
      },
      {
        id: "a",
        type: "sign_in",
        detail: "passkey",
        ipAddress: null,
        device: null,
        createdAt: new Date("2026-12-29T09:05:00Z"),
      },
    ]);

    expect(rows).toEqual([
      {
        id: "b",
        label: "Wrong two-factor code entered",
        at: "2026-12-30T14:00:00.000Z",
        atLabel: "Dec 30, 2026, 2:00 PM UTC",
        device: "Firefox on Windows",
        ipAddress: "203.0.113.7",
        warning: true,
      },
      {
        id: "a",
        label: "Signed in with a passkey",
        at: "2026-12-29T09:05:00.000Z",
        atLabel: "Dec 29, 2026, 9:05 AM UTC",
        device: "Unknown device",
        ipAddress: null,
        warning: false,
      },
    ]);
  });

  it("marks only events worth a second look", () => {
    const warnings = SECURITY_EVENT_TYPES.filter(isWarningEvent);
    expect(warnings).toEqual(["two_factor_failed", "two_factor_disabled"]);
  });
});
