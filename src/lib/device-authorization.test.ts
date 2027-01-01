import { describe, expect, it } from "vitest";
import {
  DEVICE_CLIENTS,
  deviceClientName,
  deviceErrorMessage,
  devicePagePath,
  formatUserCode,
  isAllowedDeviceClient,
  normalizeUserCode,
  validateUserCode,
} from "./device-authorization";

describe("device clients", () => {
  it("allows only the listed client ids", () => {
    expect(isAllowedDeviceClient("gatehouse-cli")).toBe(true);
    expect(isAllowedDeviceClient("other-tool")).toBe(false);
    expect(isAllowedDeviceClient("")).toBe(false);
    expect(isAllowedDeviceClient(undefined)).toBe(false);
    // Not fooled by names every object has.
    expect(isAllowedDeviceClient("toString")).toBe(false);
    expect(isAllowedDeviceClient("__proto__")).toBe(false);
  });

  it("names listed clients and never echoes an unknown id", () => {
    expect(deviceClientName("gatehouse-cli")).toBe(
      DEVICE_CLIENTS["gatehouse-cli"],
    );
    expect(deviceClientName("<b>evil</b>")).toBe("Unknown client");
    expect(deviceClientName(null)).toBe("Unknown client");
  });
});

describe("user codes", () => {
  it("normalizes case, spaces and dashes", () => {
    expect(normalizeUserCode(" abcd-efgh ")).toBe("ABCDEFGH");
    expect(formatUserCode("abcdefgh")).toBe("ABCD-EFGH");
    expect(formatUserCode("abc")).toBe("ABC");
  });

  it("accepts 8 characters from the code alphabet", () => {
    expect(validateUserCode("ABCD-EFGH")).toBeNull();
    expect(validateUserCode("wxyz 2345")).toBeNull();
  });

  it("explains an empty, short or impossible code", () => {
    expect(validateUserCode("  ")).toBe("Enter the code shown on your device.");
    expect(validateUserCode("ABC")).toMatch(/8 letters and digits/);
    // 0, O, 1 and I are not in the alphabet.
    expect(validateUserCode("ABCD-EFG0")).toMatch(/8 letters and digits/);
    expect(validateUserCode("ABCDEFGHJ")).toMatch(/8 letters and digits/);
  });

  it("builds the page path with the code filled in", () => {
    expect(devicePagePath()).toBe("/device");
    expect(devicePagePath("")).toBe("/device");
    expect(devicePagePath("abcd-efgh")).toBe("/device?user_code=ABCDEFGH");
    expect(devicePagePath("a&b=c")).toBe("/device?user_code=ABC");
  });
});

describe("deviceErrorMessage", () => {
  it("explains a wrong, expired, used or someone else's code", () => {
    expect(
      deviceErrorMessage({
        status: 400,
        error: "invalid_request",
        error_description: "Invalid user code",
      }),
    ).toMatch(/not valid/);
    expect(deviceErrorMessage({ status: 400, error: "expired_token" })).toMatch(
      /expired/,
    );
    expect(
      deviceErrorMessage({
        status: 400,
        error: "invalid_request",
        error_description: "Device code already processed",
      }),
    ).toMatch(/already approved or denied/);
    expect(deviceErrorMessage({ status: 403, error: "access_denied" })).toMatch(
      /another account/,
    );
  });

  it("answers 401, 429 and anything else like the other flows", () => {
    expect(deviceErrorMessage({ status: 401, error: "unauthorized" })).toMatch(
      /session has ended/,
    );
    expect(deviceErrorMessage({ status: 429 })).toMatch(/too many/i);
    expect(deviceErrorMessage({ status: 500, error: "server_error" })).toBe(
      deviceErrorMessage(null),
    );
  });
});
