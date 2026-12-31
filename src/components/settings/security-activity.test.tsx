// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SecurityActivity } from "@/components/settings/security-activity";

afterEach(() => {
  cleanup();
});

describe("SecurityActivity", () => {
  it("lists the events with their time, device and IP", () => {
    render(
      <SecurityActivity
        rows={[
          {
            id: "1",
            label: "Wrong two-factor code entered",
            at: "2026-12-30T14:00:00.000Z",
            atLabel: "Dec 30, 2026, 2:00 PM UTC",
            device: "Firefox on Windows",
            ipAddress: "203.0.113.7",
            warning: true,
          },
          {
            id: "2",
            label: "Signed in with a passkey",
            at: "2026-12-29T09:05:00.000Z",
            atLabel: "Dec 29, 2026, 9:05 AM UTC",
            device: "Unknown device",
            ipAddress: null,
            warning: false,
          },
        ]}
      />,
    );

    const list = screen.getByRole("list", {
      name: "Recent security activity",
    });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toBe(
      "Check:Wrong two-factor code enteredDec 30, 2026, 2:00 PM UTC · Firefox on Windows · 203.0.113.7",
    );
    expect(items[1].textContent).toBe(
      "Signed in with a passkeyDec 29, 2026, 9:05 AM UTC · Unknown device",
    );
    expect(items[0].querySelector("time")?.getAttribute("datetime")).toBe(
      "2026-12-30T14:00:00.000Z",
    );
  });

  it("says when there is nothing yet", () => {
    render(<SecurityActivity rows={[]} />);

    expect(screen.getByText("No security activity yet.")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });
});
