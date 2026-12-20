import { describe, expect, it } from "vitest";
import { absoluteUrl, siteConfig } from "./site";

describe("absoluteUrl", () => {
  it("joins base and path with one slash", () => {
    expect(absoluteUrl("/sign-in", "http://localhost:3000/")).toBe(
      "http://localhost:3000/sign-in",
    );
    expect(absoluteUrl("sign-in", "http://localhost:3000")).toBe(
      "http://localhost:3000/sign-in",
    );
  });

  it("returns the base for an empty path", () => {
    expect(absoluteUrl("/", "https://example.com/")).toBe(
      "https://example.com",
    );
  });
});

describe("siteConfig", () => {
  it("has a name and description", () => {
    expect(siteConfig.name).toBe("Gatehouse");
    expect(siteConfig.description.length).toBeGreaterThan(0);
  });
});
