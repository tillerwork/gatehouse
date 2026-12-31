import { describe, expect, it } from "vitest";
import {
  LAST_LOGIN_METHOD_COOKIE_NAME,
  LAST_LOGIN_METHOD_MAX_AGE_SECONDS,
  LAST_LOGIN_METHODS,
  lastUsedSignInOption,
  parseLastLoginMethod,
  resolveAppLoginMethod,
  signInOptionFor,
} from "./last-login-method";
import { lastLoginMethodPluginOptions } from "./last-login-method-plugin";
import { COOKIE_PREFIX, SESSION_COOKIE_NAME } from "./session-policy";

describe("the last login method cookie", () => {
  it("has the app's prefix and is not the session cookie", () => {
    expect(LAST_LOGIN_METHOD_COOKIE_NAME).toBe(
      `${COOKIE_PREFIX}.last_used_login_method`,
    );
    expect(LAST_LOGIN_METHOD_COOKIE_NAME).not.toBe(SESSION_COOKIE_NAME);
  });

  it("lasts 30 days", () => {
    expect(LAST_LOGIN_METHOD_MAX_AGE_SECONDS).toBe(2_592_000);
  });

  it("is passed to Better Auth as cookie only, with the app's name and lifetime", () => {
    const options = lastLoginMethodPluginOptions();

    expect(options).toMatchObject({
      cookieName: LAST_LOGIN_METHOD_COOKIE_NAME,
      maxAge: LAST_LOGIN_METHOD_MAX_AGE_SECONDS,
      storeInDatabase: false,
    });
  });
});

describe("parseLastLoginMethod", () => {
  it.each(LAST_LOGIN_METHODS)("accepts %s", (method) => {
    expect(parseLastLoginMethod(method)).toBe(method);
  });

  it.each([
    undefined,
    null,
    42,
    "",
    "Email",
    " github",
    "github ",
    "password",
    "Email-OTP",
    "siwe",
    "<script>alert(1)</script>",
  ])("refuses %j", (value) => {
    expect(parseLastLoginMethod(value)).toBeNull();
  });
});

describe("signInOptionFor", () => {
  it("puts email and username on the one password form", () => {
    expect(signInOptionFor("email")).toBe("password");
    expect(signInOptionFor("username")).toBe("password");
  });

  it.each(["github", "google", "magic-link", "email-otp", "passkey"] as const)(
    "keeps %s as its own option",
    (method) => {
      expect(signInOptionFor(method)).toBe(method);
    },
  );
});

describe("lastUsedSignInOption", () => {
  it("maps a known value and drops anything else", () => {
    expect(lastUsedSignInOption("username")).toBe("password");
    expect(lastUsedSignInOption("google")).toBe("google");
    expect(lastUsedSignInOption("discord")).toBeNull();
    expect(lastUsedSignInOption(null)).toBeNull();
  });
});

describe("resolveAppLoginMethod", () => {
  it("names a username sign-in and leaves every other path to Better Auth", () => {
    expect(resolveAppLoginMethod("/sign-in/username")).toBe("username");
    expect(resolveAppLoginMethod("/sign-in/email")).toBeNull();
    expect(resolveAppLoginMethod("/callback/github")).toBeNull();
    expect(resolveAppLoginMethod(undefined)).toBeNull();
  });

  it("is the plugin's custom resolver", () => {
    const { customResolveMethod } = lastLoginMethodPluginOptions();
    const resolve = (path: string) =>
      customResolveMethod({ path } as Parameters<
        typeof customResolveMethod
      >[0]);

    expect(resolve("/sign-in/username")).toBe("username");
    expect(resolve("/sign-out")).toBeNull();
  });
});
