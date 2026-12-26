import { describe, expect, it } from "vitest";
import { describeUserAgent } from "./user-agent";

const AGENTS = {
  chromeMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  safariMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  firefoxWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
  edgeWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  operaLinux:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0",
  safariIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  chromeIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  safariIpad:
    "Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  chromeAndroid:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  samsungAndroid:
    "Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  chromeOS:
    "Mozilla/5.0 (X11; CrOS x86_64 15917.71.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  firefoxLinux:
    "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
};

describe("describeUserAgent", () => {
  it.each([
    [AGENTS.chromeMac, "Chrome on macOS"],
    [AGENTS.safariMac, "Safari on macOS"],
    [AGENTS.firefoxWindows, "Firefox on Windows"],
    [AGENTS.edgeWindows, "Edge on Windows"],
    [AGENTS.operaLinux, "Opera on Linux"],
    [AGENTS.safariIphone, "Safari on iOS"],
    [AGENTS.chromeIphone, "Chrome on iOS"],
    [AGENTS.safariIpad, "Safari on iPadOS"],
    [AGENTS.chromeAndroid, "Chrome on Android"],
    [AGENTS.samsungAndroid, "Samsung Internet on Android"],
    [AGENTS.chromeOS, "Chrome on ChromeOS"],
    [AGENTS.firefoxLinux, "Firefox on Linux"],
  ])("describes %s", (userAgent, label) => {
    expect(describeUserAgent(userAgent).label).toBe(label);
  });

  it("returns the parts separately", () => {
    expect(describeUserAgent(AGENTS.firefoxWindows)).toEqual({
      browser: "Firefox",
      os: "Windows",
      label: "Firefox on Windows",
    });
  });

  it("says so when it does not know the browser or the system", () => {
    expect(describeUserAgent("curl/8.5.0").label).toBe("Unknown device");
    expect(describeUserAgent("SomeBot/1.0 (Windows NT 10.0)").label).toBe(
      "Unknown browser on Windows",
    );
    expect(describeUserAgent("Mozilla/5.0 Firefox/133.0").label).toBe(
      "Firefox",
    );
  });

  it("handles a missing user agent", () => {
    for (const value of [null, undefined, "", "   "]) {
      expect(describeUserAgent(value)).toEqual({
        browser: null,
        os: null,
        label: "Unknown device",
      });
    }
  });
});
