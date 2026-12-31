// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdminSessionRow } from "@/lib/admin-sessions";
import { AdminUserSessions } from "./admin-user-sessions";

// The server action has its own tests against a real database.
const revokeUserSessions = vi.fn();
vi.mock("@/app/admin/actions", () => ({
  revokeUserSessions: (...args: unknown[]) => revokeUserSessions(...args),
}));

const LAPTOP: AdminSessionRow = {
  id: "s-laptop",
  device: "Firefox on Windows",
  createdAt: "2026-12-26T17:30:00.000Z",
  createdLabel: "Dec 26, 2026, 5:30 PM UTC",
  lastActiveAt: "2026-12-30T08:05:00.000Z",
  lastActiveLabel: "Dec 30, 2026, 8:05 AM UTC",
  expiresAt: "2027-01-06T08:05:00.000Z",
  expiresLabel: "Jan 6, 2027, 8:05 AM UTC",
};
const PHONE: AdminSessionRow = {
  ...LAPTOP,
  id: "s-phone",
  device: "Safari on iOS",
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup(
  rows: AdminSessionRow[] = [LAPTOP, PHONE],
  { canRevoke = true }: { canRevoke?: boolean } = {},
) {
  const user = userEvent.setup();
  render(
    <AdminUserSessions
      userId="u-grace"
      label="Grace Hopper"
      rows={rows}
      canRevoke={canRevoke}
    />,
  );
  return { user };
}

const signOutButton = () =>
  screen.getByRole("button", { name: "Sign out everywhere" });

describe("AdminUserSessions", () => {
  it("lists each session's device and times", () => {
    setup();

    expect(screen.getByText("Signed in on 2 devices.")).toBeTruthy();
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    const laptop = within(items[0]);
    expect(laptop.getByText("Firefox on Windows")).toBeTruthy();
    for (const [label, iso] of [
      [LAPTOP.createdLabel, LAPTOP.createdAt],
      [LAPTOP.lastActiveLabel, LAPTOP.lastActiveAt],
      [LAPTOP.expiresLabel, LAPTOP.expiresAt],
    ]) {
      expect(laptop.getByText(label).getAttribute("datetime")).toBe(iso);
    }
  });

  it("asks for a second click before signing the user out", async () => {
    const { user } = setup();

    await user.click(signOutButton());

    expect(revokeUserSessions).not.toHaveBeenCalled();
    const confirm = within(
      screen.getByRole("group", {
        name: "Confirm signing Grace Hopper out everywhere",
      }),
    );
    expect(
      confirm.getByText(
        "Sign Grace Hopper out of every device? They can sign in again.",
      ),
    ).toBeTruthy();

    await user.click(confirm.getByRole("button", { name: "Cancel" }));

    expect(revokeUserSessions).not.toHaveBeenCalled();
    expect(signOutButton()).toBeTruthy();
  });

  it("calls the server action with the user's id on confirm", async () => {
    revokeUserSessions.mockResolvedValue({ ok: true });
    const { user } = setup();

    await user.click(signOutButton());
    await user.click(
      screen.getByRole("button", { name: "Yes, sign out everywhere" }),
    );

    expect(revokeUserSessions).toHaveBeenCalledOnce();
    expect(revokeUserSessions).toHaveBeenCalledWith("u-grace");
    expect(screen.getByRole("status").textContent).toBe(
      "Grace Hopper was signed out everywhere.",
    );
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("shows the action's refusal", async () => {
    revokeUserSessions.mockResolvedValue({
      ok: false,
      error: "Only admins can do that.",
    });
    const { user } = setup();

    await user.click(signOutButton());
    await user.click(
      screen.getByRole("button", { name: "Yes, sign out everywhere" }),
    );

    expect(screen.getByRole("alert").textContent).toContain(
      "Only admins can do that.",
    );
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("shows a generic error when the action throws", async () => {
    revokeUserSessions.mockRejectedValue(new Error("network down"));
    const { user } = setup();

    await user.click(signOutButton());
    await user.click(
      screen.getByRole("button", { name: "Yes, sign out everywhere" }),
    );

    const alert = screen.getByRole("alert");
    expect(alert.textContent).not.toContain("network down");
    expect(alert.textContent?.length).toBeGreaterThan(0);
  });

  it("disables the button when the user has no sessions", () => {
    setup([]);

    expect(screen.getByText("Not signed in anywhere.")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    expect((signOutButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("offers no sign-out on an admin's own page", () => {
    setup([LAPTOP], { canRevoke: false });

    expect(
      screen.queryByRole("button", { name: "Sign out everywhere" }),
    ).toBeNull();
    expect(screen.getByText(/These are your own sessions/)).toBeTruthy();
  });
});
