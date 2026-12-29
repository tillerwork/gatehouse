import { describe, expect, it } from "vitest";
import {
  AVATAR_URL_MAX_LENGTH,
  INVALID_AVATAR_URL,
  INVALID_PROFILE_NAME,
  PROFILE_NAME_MAX_LENGTH,
  profileErrorMessage,
  profileUpdate,
  validateAvatarUrl,
  validateProfile,
  validateProfileName,
} from "./profile";

describe("validateProfileName", () => {
  it("accepts a normal name", () => {
    expect(validateProfileName("Ada Lovelace")).toBeUndefined();
  });

  it.each(["", "   ", "\t\n"])("asks for a name when given %j", (name) => {
    expect(validateProfileName(name)).toBe("Enter your name.");
  });

  it(`accepts ${PROFILE_NAME_MAX_LENGTH} characters and refuses one more`, () => {
    expect(PROFILE_NAME_MAX_LENGTH).toBe(80);
    expect(
      validateProfileName("a".repeat(PROFILE_NAME_MAX_LENGTH)),
    ).toBeUndefined();
    expect(validateProfileName("a".repeat(PROFILE_NAME_MAX_LENGTH + 1))).toBe(
      "Use at most 80 characters.",
    );
  });

  it("measures the name after trimming", () => {
    expect(
      validateProfileName(`  ${"a".repeat(PROFILE_NAME_MAX_LENGTH)}  `),
    ).toBeUndefined();
  });

  it("counts characters, not UTF-16 code units", () => {
    expect(
      validateProfileName("😀".repeat(PROFILE_NAME_MAX_LENGTH)),
    ).toBeUndefined();
  });
});

describe("validateAvatarUrl", () => {
  it.each(["", "   "])("allows no avatar (%j)", (url) => {
    expect(validateAvatarUrl(url)).toBeUndefined();
  });

  it.each([
    "https://avatars.githubusercontent.com/u/1?v=4",
    "https://images.example.test/a%20b.png",
    "  https://images.example.test/ada.png  ",
  ])("accepts %s", (url) => {
    expect(validateAvatarUrl(url)).toBeUndefined();
  });

  it.each([
    "http://images.example.test/ada.png",
    "javascript:alert(1)",
    "data:image/png;base64,iVBORw0KGgo=",
    "ftp://images.example.test/ada.png",
  ])("refuses the non-https link %s", (url) => {
    expect(validateAvatarUrl(url)).toBe(
      "Use a link that starts with https://.",
    );
  });

  it.each(["/images/ada.png", "images.example.test/ada.png", "not a url"])(
    "refuses %j, which is not a full link",
    (url) => {
      expect(validateAvatarUrl(url)).toMatch(/Enter a full link/);
    },
  );

  it("refuses a link with credentials in it", () => {
    expect(validateAvatarUrl("https://user:pw@example.test/a.png")).toMatch(
      /without a user name or password/,
    );
  });

  it("refuses an overlong link", () => {
    const url = `https://example.test/${"a".repeat(AVATAR_URL_MAX_LENGTH)}`;
    expect(validateAvatarUrl(url)).toMatch(/at most 2048 characters/);
  });
});

describe("validateProfile", () => {
  it("returns no errors for valid values", () => {
    expect(
      validateProfile({ name: "Ada", image: "https://example.test/a.png" }),
    ).toEqual({});
  });

  it("returns an error per bad field", () => {
    expect(
      validateProfile({ name: "", image: "http://example.test/a.png" }),
    ).toEqual({
      name: "Enter your name.",
      image: "Use a link that starts with https://.",
    });
  });
});

describe("profileUpdate", () => {
  it("trims the values", () => {
    expect(
      profileUpdate({ name: "  Ada  ", image: " https://example.test/a.png " }),
    ).toEqual({ name: "Ada", image: "https://example.test/a.png" });
  });

  it("sends null to remove the avatar", () => {
    expect(profileUpdate({ name: "Ada", image: "  " })).toEqual({
      name: "Ada",
      image: null,
    });
  });
});

describe("profileErrorMessage", () => {
  it("shows the server's message for a broken profile rule", () => {
    expect(
      profileErrorMessage({
        status: 400,
        code: INVALID_PROFILE_NAME,
        message: "Enter your name.",
      }),
    ).toBe("Enter your name.");
    expect(
      profileErrorMessage({
        status: 400,
        code: INVALID_AVATAR_URL,
        message: "Use a link that starts with https://.",
      }),
    ).toBe("Use a link that starts with https://.");
  });

  it("explains the rate limit and an ended session", () => {
    expect(profileErrorMessage({ status: 429 })).toMatch(/Too many/);
    expect(profileErrorMessage({ status: 401 })).toMatch(/Sign in again/);
  });

  it("falls back to a generic message", () => {
    expect(profileErrorMessage({ status: 500, message: "db down" })).toBe(
      "Something went wrong. Please try again.",
    );
    expect(profileErrorMessage(null)).toBe(
      "Something went wrong. Please try again.",
    );
  });
});
