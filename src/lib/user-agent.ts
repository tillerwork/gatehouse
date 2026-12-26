/**
 * Turns a browser's user agent string into a short device description for
 * the sessions page, such as "Chrome on macOS". Pure and dependency-free: it
 * only needs to tell common browsers and systems apart, not identify exact
 * versions. Anything it does not recognise is shown as unknown rather than
 * guessed.
 */

export type DeviceDescription = {
  /** The browser, such as `Firefox`, or `null` when unknown. */
  browser: string | null;
  /** The operating system, such as `Windows`, or `null` when unknown. */
  os: string | null;
  /** What the page shows, such as `Firefox on Windows`. */
  label: string;
};

/** Checked in order: Edge and Opera also say "Chrome", Chrome says "Safari". */
const BROWSERS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bEdg(e|A|iOS)?\//, "Edge"],
  [/\bOPR\/|\bOpera\b/, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\bFirefox\/|\bFxiOS\//, "Firefox"],
  [/\bChrome\/|\bCriOS\/|\bChromium\//, "Chrome"],
  [/\bVersion\/[\d.]+.*\bSafari\//, "Safari"],
];

/** Checked in order: iPhone and Android agents also mention other systems. */
const SYSTEMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\biPhone\b|\biPod\b/, "iOS"],
  [/\biPad\b/, "iPadOS"],
  [/\bAndroid\b/, "Android"],
  [/\bWindows\b/, "Windows"],
  [/\bCrOS\b/, "ChromeOS"],
  [/\bMac OS X\b|\bMacintosh\b/, "macOS"],
  [/\bLinux\b/, "Linux"],
];

function firstMatch(
  userAgent: string,
  rules: ReadonlyArray<readonly [RegExp, string]>,
): string | null {
  for (const [pattern, name] of rules) {
    if (pattern.test(userAgent)) return name;
  }
  return null;
}

/** Describes the device behind a user agent string. */
export function describeUserAgent(
  userAgent: string | null | undefined,
): DeviceDescription {
  const ua = userAgent?.trim() ?? "";
  const browser = ua ? firstMatch(ua, BROWSERS) : null;
  const os = ua ? firstMatch(ua, SYSTEMS) : null;

  let label: string;
  if (browser && os) label = `${browser} on ${os}`;
  else if (browser) label = browser;
  else if (os) label = `Unknown browser on ${os}`;
  else label = "Unknown device";

  return { browser, os, label };
}
