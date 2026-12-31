import { describe, expect, it } from "vitest";
import {
  API_KEY_EXPIRY_OPTIONS,
  API_KEY_NAME_MAX_LENGTH,
  API_KEY_PREFIX,
  API_KEY_START_LENGTH,
  apiKeyExpiresIn,
  DEFAULT_API_KEY_EXPIRY,
  toApiKeyRows,
  validateApiKeyName,
} from "./api-keys";

describe("validateApiKeyName", () => {
  it.each(["Deploy script", " CI ", "x".repeat(API_KEY_NAME_MAX_LENGTH)])(
    "accepts %j",
    (name) => {
      expect(validateApiKeyName(name)).toBeUndefined();
    },
  );

  it("asks for a name when it is empty or blank", () => {
    expect(validateApiKeyName("")).toBe("Give the key a name.");
    expect(validateApiKeyName("   ")).toBe("Give the key a name.");
  });

  it("refuses a name that is too long once trimmed", () => {
    expect(validateApiKeyName("x".repeat(API_KEY_NAME_MAX_LENGTH + 1))).toBe(
      `Use at most ${API_KEY_NAME_MAX_LENGTH} characters.`,
    );
    expect(
      validateApiKeyName(` ${"x".repeat(API_KEY_NAME_MAX_LENGTH)} `),
    ).toBeUndefined();
  });
});

describe("apiKeyExpiresIn", () => {
  it("turns each offered choice into seconds, or null for never", () => {
    expect(apiKeyExpiresIn("30")).toBe(30 * 86_400);
    expect(apiKeyExpiresIn("90")).toBe(90 * 86_400);
    expect(apiKeyExpiresIn("365")).toBe(365 * 86_400);
    expect(apiKeyExpiresIn("never")).toBeNull();
  });

  it("returns undefined for anything the form does not offer", () => {
    expect(apiKeyExpiresIn("400")).toBeUndefined();
    expect(apiKeyExpiresIn("")).toBeUndefined();
  });

  it("offers the default and stays within a year", () => {
    expect(API_KEY_EXPIRY_OPTIONS.map((o) => o.value)).toContain(
      DEFAULT_API_KEY_EXPIRY,
    );
    for (const option of API_KEY_EXPIRY_OPTIONS) {
      if (option.seconds !== null) {
        expect(option.seconds).toBeLessThanOrEqual(365 * 86_400);
      }
    }
  });
});

describe("the key format", () => {
  it("shows the prefix and 4 letters in lists", () => {
    expect(API_KEY_PREFIX).toBe("gth_");
    expect(API_KEY_START_LENGTH).toBe(8);
  });
});

describe("toApiKeyRows", () => {
  const now = new Date("2026-12-31T12:00:00Z");

  it("lists keys newest first with readable dates", () => {
    const rows = toApiKeyRows(
      [
        {
          id: "old",
          name: "Old",
          start: "gth_abcd",
          createdAt: new Date("2026-01-02T00:00:00Z"),
          lastRequest: null,
          expiresAt: null,
        },
        {
          id: "new",
          name: "New",
          start: "gth_wxyz",
          createdAt: new Date("2026-12-30T00:00:00Z"),
          lastRequest: new Date("2026-12-31T00:00:00Z"),
          expiresAt: new Date("2027-03-30T00:00:00Z"),
        },
      ],
      now,
    );

    expect(rows.map((row) => row.id)).toEqual(["new", "old"]);
    expect(rows[0]).toEqual({
      id: "new",
      name: "New",
      start: "gth_wxyz…",
      createdAt: "Dec 30, 2026",
      lastUsed: "Dec 31, 2026",
      expires: "Expires Mar 30, 2027",
      expired: false,
    });
    expect(rows[1]).toMatchObject({
      lastUsed: "Never",
      expires: "Never expires",
    });
  });

  it("marks an expired key and fills in a missing name or start", () => {
    const [row] = toApiKeyRows(
      [
        {
          id: "k",
          name: " ",
          start: null,
          createdAt: new Date("2026-01-01T00:00:00Z"),
          lastRequest: null,
          expiresAt: new Date("2026-06-01T00:00:00Z"),
        },
      ],
      now,
    );

    expect(row).toMatchObject({
      name: "Unnamed key",
      start: "Hidden",
      expires: "Expired Jun 1, 2026",
      expired: true,
    });
  });
});
