import { describe, expect, it } from "vitest";
import {
  decodeBase32,
  hotpCode,
  secretFromTotpURI,
  totpCode,
  wrongTotpCode,
} from "./totp-test-utils";

// The SHA-1 key from the RFC 4226 and RFC 6238 test vectors.
const RFC_SECRET = Buffer.from("12345678901234567890", "ascii");

describe("totp test utils", () => {
  it("decode base32", () => {
    expect(decodeBase32("JBSWY3DPEHPK3PXP").toString("hex")).toBe(
      "48656c6c6f21deadbeef",
    );
    expect(decodeBase32("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ")).toEqual(
      RFC_SECRET,
    );
  });

  it("match the RFC 4226 HOTP test vectors", () => {
    expect(hotpCode(RFC_SECRET, 0)).toBe("755224");
    expect(hotpCode(RFC_SECRET, 1)).toBe("287082");
    expect(hotpCode(RFC_SECRET, 9)).toBe("520489");
  });

  it("match the RFC 6238 TOTP test vectors (last 6 digits)", () => {
    expect(totpCode(RFC_SECRET, 59_000)).toBe("287082");
    expect(totpCode(RFC_SECRET, 1_111_111_109_000)).toBe("081804");
    expect(totpCode(RFC_SECRET, 1_234_567_890_000)).toBe("005924");
  });

  it("read the secret from an otpauth URI", () => {
    expect(
      secretFromTotpURI(
        "otpauth://totp/App:a%40b.test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=App",
      ),
    ).toEqual(RFC_SECRET);
  });

  it("make a code that is wrong for the previous, current and next step", () => {
    const time = 1_234_567_890_000;
    const wrong = wrongTotpCode(RFC_SECRET, time);

    expect(wrong).toMatch(/^\d{6}$/);
    for (const offset of [-30_000, 0, 30_000]) {
      expect(wrong).not.toBe(totpCode(RFC_SECRET, time + offset));
    }
  });
});
