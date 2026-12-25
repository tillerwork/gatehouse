import { describe, expect, it } from "vitest";
import {
  COOKIE_PREFIX,
  cookieOptions,
  SESSION_COOKIE_NAME,
  sessionOptions,
  shouldUseSecureCookies,
} from "@/lib/session-policy";

describe("sessionOptions", () => {
  it("sets the session lifetime, refresh and freshness explicitly", () => {
    expect(sessionOptions).toEqual({
      expiresIn: 7 * 24 * 60 * 60,
      updateAge: 24 * 60 * 60,
      freshAge: 24 * 60 * 60,
    });
  });
});

describe("cookie names", () => {
  it("use the app's own prefix instead of Better Auth's default", () => {
    expect(COOKIE_PREFIX).toBe("gatehouse");
    expect(SESSION_COOKIE_NAME).toBe("gatehouse.session_token");
  });
});

describe("shouldUseSecureCookies", () => {
  it.each([
    ["https://app.example.com", "production", true],
    ["https://app.example.com", "development", true],
    ["https://localhost:3000", "test", true],
    ["http://app.example.com", "production", true],
    ["http://10.0.0.5:3000", "production", true],
    ["http://localhost:3000", "production", false],
    ["http://127.0.0.1:3000", "production", false],
    ["http://[::1]:3000", "production", false],
    ["http://localhost:3000", "development", false],
    ["http://localhost:3000", "test", false],
    ["http://localhost:3000", undefined, false],
    ["http://app.example.com", "development", false],
  ] as const)("%s with NODE_ENV=%s → %s", (baseURL, nodeEnv, expected) => {
    expect(shouldUseSecureCookies({ baseURL, nodeEnv })).toBe(expected);
  });

  it("does not treat a host that only starts with localhost as loopback", () => {
    expect(
      shouldUseSecureCookies({
        baseURL: "http://localhost.example.com",
        nodeEnv: "production",
      }),
    ).toBe(true);
  });
});

describe("cookieOptions", () => {
  it("are HttpOnly and SameSite=Lax on every cookie, Secure when required", () => {
    expect(
      cookieOptions({
        baseURL: "https://app.example.com",
        nodeEnv: "production",
      }),
    ).toEqual({
      cookiePrefix: "gatehouse",
      useSecureCookies: true,
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", path: "/" },
    });
  });

  it("never set secure: false in the default attributes", () => {
    const { defaultCookieAttributes } = cookieOptions({
      baseURL: "http://localhost:3000",
      nodeEnv: "development",
    });

    expect(defaultCookieAttributes).not.toHaveProperty("secure");
  });
});
