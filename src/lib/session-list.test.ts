import { describe, expect, it } from "vitest";
import {
  formatSessionTime,
  sessionsSummary,
  toSessionRows,
} from "./session-list";

const FIREFOX_WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";

describe("formatSessionTime", () => {
  it("shows the date and time in UTC, labelled", () => {
    expect(formatSessionTime(new Date("2026-12-26T17:30:00Z"))).toBe(
      "Dec 26, 2026, 5:30 PM UTC",
    );
  });
});

describe("toSessionRows", () => {
  it("turns sessions into plain rows, keeping the order", () => {
    const rows = toSessionRows([
      {
        id: "s1",
        userAgent: FIREFOX_WINDOWS,
        createdAt: new Date("2026-12-26T17:30:00Z"),
        current: true,
      },
      {
        id: "s2",
        userAgent: null,
        createdAt: new Date("2026-12-20T08:05:00Z"),
        current: false,
      },
    ]);

    expect(rows).toEqual([
      {
        id: "s1",
        device: "Firefox on Windows",
        createdAt: "2026-12-26T17:30:00.000Z",
        createdLabel: "Dec 26, 2026, 5:30 PM UTC",
        current: true,
      },
      {
        id: "s2",
        device: "Unknown device",
        createdAt: "2026-12-20T08:05:00.000Z",
        createdLabel: "Dec 20, 2026, 8:05 AM UTC",
        current: false,
      },
    ]);
  });
});

describe("sessionsSummary", () => {
  const row = (current: boolean) => ({
    id: crypto.randomUUID(),
    device: "Chrome on macOS",
    createdAt: "",
    createdLabel: "",
    current,
  });

  it("counts the other sessions", () => {
    expect(sessionsSummary([row(true)])).toBe(
      "You are only signed in on this device.",
    );
    expect(sessionsSummary([row(true), row(false)])).toBe(
      "You are signed in on this device and 1 other session.",
    );
    expect(sessionsSummary([row(true), row(false), row(false)])).toBe(
      "You are signed in on this device and 2 other sessions.",
    );
  });
});
