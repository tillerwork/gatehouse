import { describe, expect, it } from "vitest";
import { errorReference } from "./error-pages";

describe("errorReference", () => {
  it("returns the digest Next.js gives server errors", () => {
    const error = Object.assign(new Error("hidden"), { digest: "2811358495" });

    expect(errorReference(error)).toBe("2811358495");
  });

  it("returns nothing for an error without a digest", () => {
    expect(
      errorReference(new Error("internal detail about the database")),
    ).toBeUndefined();
  });

  it("never falls back to the message, stack or another field", () => {
    const error = Object.assign(new Error("secret message"), {
      digest: "secret message with spaces",
    });

    expect(errorReference(error)).toBeUndefined();
  });

  it("refuses digests that are too long or not strings", () => {
    expect(errorReference({ digest: "a".repeat(65) })).toBeUndefined();
    expect(errorReference({ digest: 12345 })).toBeUndefined();
    expect(errorReference({ digest: "<script>" })).toBeUndefined();
  });

  it("handles thrown values that are not objects", () => {
    expect(errorReference("a string was thrown")).toBeUndefined();
    expect(errorReference(null)).toBeUndefined();
    expect(errorReference(undefined)).toBeUndefined();
  });
});
