import { describe, expect, it } from "vitest";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  MAX_BEARER_TOKEN_LENGTH,
  accessTokenAudience,
  accessTokenClaims,
  accessTokenIssuer,
  bearerTokenFrom,
} from "@/lib/access-tokens";

describe("ACCESS_TOKEN_TTL_SECONDS", () => {
  it("keeps tokens short-lived", () => {
    expect(ACCESS_TOKEN_TTL_SECONDS).toBe(900);
  });
});

describe("accessTokenIssuer / accessTokenAudience", () => {
  it.each([
    ["http://localhost:3000", "http://localhost:3000"],
    ["https://app.example.com/", "https://app.example.com"],
    ["https://app.example.com/some/path", "https://app.example.com"],
  ])("uses the origin of %s", (baseURL, origin) => {
    expect(accessTokenIssuer(baseURL)).toBe(origin);
    expect(accessTokenAudience(baseURL)).toBe(origin);
  });
});

describe("accessTokenClaims", () => {
  it("keeps only the name and email", () => {
    const user = {
      id: "u1",
      name: "Ada",
      email: "ada@example.test",
      role: "admin",
      banned: false,
      twoFactorEnabled: true,
    };

    expect(accessTokenClaims(user)).toEqual({
      name: "Ada",
      email: "ada@example.test",
    });
  });
});

describe("bearerTokenFrom", () => {
  it.each([
    ["Bearer abc.def.ghi", "abc.def.ghi"],
    ["bearer abc.def.ghi", "abc.def.ghi"],
    ["BEARER  abc.def.ghi ", "abc.def.ghi"],
  ])("reads %j", (header, token) => {
    expect(bearerTokenFrom(header)).toBe(token);
  });

  it.each([
    null,
    "",
    "Bearer",
    "Bearer ",
    "Basic dXNlcjpwYXNz",
    "abc.def.ghi",
    "Bearer abc def",
    "Token abc.def.ghi",
  ])("refuses %j", (header) => {
    expect(bearerTokenFrom(header)).toBeNull();
  });

  it("refuses a header longer than the limit", () => {
    const long = `Bearer ${"a".repeat(MAX_BEARER_TOKEN_LENGTH)}`;

    expect(bearerTokenFrom(long)).toBeNull();
  });
});
