import { describe, expect, it } from "vitest";
import {
  deviceSummary,
  requestIp,
  securityLogPlugin,
} from "@/lib/security-log-plugin";

describe("requestIp", () => {
  it("reads a single forwarded address", () => {
    expect(requestIp(new Headers({ "x-forwarded-for": "203.0.113.7" }))).toBe(
      "203.0.113.7",
    );
    expect(requestIp(new Headers({ "x-forwarded-for": " 2001:db8::1 " }))).toBe(
      "2001:db8::1",
    );
  });

  it("ignores a chain, a non-address and a missing header", () => {
    expect(
      requestIp(new Headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" })),
    ).toBeNull();
    expect(
      requestIp(
        new Headers({ "x-forwarded-for": "<script>alert(1)</script>" }),
      ),
    ).toBeNull();
    expect(requestIp(new Headers())).toBeNull();
    expect(requestIp(undefined)).toBeNull();
  });
});

describe("deviceSummary", () => {
  it("stores a short summary, never the full user agent", () => {
    const userAgent =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";

    expect(deviceSummary(userAgent)).toBe("Safari on macOS");
  });

  it("is null without a user agent", () => {
    expect(deviceSummary(undefined)).toBeNull();
    expect(deviceSummary("  ")).toBeNull();
  });
});

describe("securityLogPlugin", () => {
  it("declares its table with a cascading reference to the user", () => {
    const plugin = securityLogPlugin();

    expect(plugin.id).toBe("gatehouse-security-log");
    expect(plugin.schema.securityEvent.fields.userId.references).toEqual({
      model: "user",
      field: "id",
      onDelete: "cascade",
    });
    expect(Object.keys(plugin.schema.securityEvent.fields).sort()).toEqual([
      "createdAt",
      "detail",
      "device",
      "ipAddress",
      "type",
      "userId",
    ]);
  });
});
