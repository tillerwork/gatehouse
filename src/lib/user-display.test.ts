import { describe, expect, it } from "vitest";
import { avatarUrl, displayName, initials } from "./user-display";

const email = "ada@example.test";

describe("displayName", () => {
  it("uses the name when there is one", () => {
    expect(displayName({ name: "Ada Lovelace", email })).toBe("Ada Lovelace");
  });

  it("trims the name", () => {
    expect(displayName({ name: "  Ada  ", email })).toBe("Ada");
  });

  it.each([[""], ["   "], [null], [undefined]])(
    "falls back to the email when the name is %j",
    (name) => {
      expect(displayName({ name, email })).toBe(email);
    },
  );
});

describe("initials", () => {
  it("takes the first letters of the first and last words", () => {
    expect(initials({ name: "Ada King Lovelace", email })).toBe("AL");
  });

  it("uses one letter for a one-word name", () => {
    expect(initials({ name: "ada", email })).toBe("A");
  });

  it("ignores extra whitespace and punctuation-only words", () => {
    expect(initials({ name: "  grace   -  hopper ", email })).toBe("GH");
  });

  it("skips leading punctuation inside a word", () => {
    expect(initials({ name: "(Ada) 'Lovelace'", email })).toBe("AL");
  });

  it("keeps non-Latin letters", () => {
    expect(initials({ name: "Émilie du Châtelet", email })).toBe("ÉC");
    expect(initials({ name: "李 小龍", email })).toBe("李小");
  });

  it.each([[""], ["   "], [null], [undefined], ["!!"]])(
    "falls back to the email's first letter when the name is %j",
    (name) => {
      expect(initials({ name, email })).toBe("A");
    },
  );

  it("never returns an empty string", () => {
    expect(initials({ name: "", email: "@" })).toBe("?");
  });
});

describe("avatarUrl", () => {
  it("returns https image URLs", () => {
    const image = "https://avatars.githubusercontent.com/u/1?v=4";
    expect(avatarUrl({ email, image })).toBe(image);
  });

  it("allows http URLs for local development", () => {
    expect(avatarUrl({ email, image: "http://localhost:3000/a.png" })).toBe(
      "http://localhost:3000/a.png",
    );
  });

  it.each([[null], [undefined], [""], ["  "], ["not a url"]])(
    "returns null for %j",
    (image) => {
      expect(avatarUrl({ email, image })).toBeNull();
    },
  );

  it.each([
    ["javascript:alert(1)"],
    ["data:image/svg+xml,<svg onload=alert(1)>"],
    ["file:///etc/passwd"],
  ])("rejects the unsafe URL %s", (image) => {
    expect(avatarUrl({ email, image })).toBeNull();
  });
});
