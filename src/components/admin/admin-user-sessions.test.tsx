// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdminSessionRow } from "@/lib/admin";
import { AdminUserSessions } from "./admin-user-sessions";

// The real action runs on the server; tests drive its result instead. What
// it checks is proven in `src/app/admin/actions.sessions.test.ts`.
const revokeUserSessions = vi.fn();
vi.mock("@/app/admin/actions", () => ({
  revokeUserSessions: (...args: unknown[]) => revokeUserSessions(...args),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const rows: AdminSessionRow[] = [
  {
    id: "s-1",
    device: "Firefox on Windows",
    createdAt: "2026-12-30T09:15:00.000Z",
    lastActiveAt: "2027-01-01T10:30:00.000Z",
    expiresAt: "2027-01-08T12:00:00.000Z",
    createdLabel: "2026-12-30 09:15 UTC",
    lastActiveLabel: "2027-01-01 10:30 UTC",
    expiresLabel: "2027-01-08 12:00 UTC",
  },
  {
    id: "s-2",
    device: "Safari on iOS",
    createdAt: "2026-12-31T20:00:00.000Z",
    lastActiveAt: "2026-12-31T21:00:00.000Z",
    expiresAt: "2027-01-07T20:00:00.000Z",
    createdLabel: "2026-12-31 20:00 UTC",
    lastActiveLabel: "2026-12-31 21:00 UTC",
    expiresLabel: "2027-01-07 20:00 UTC",
  },
];

function setup({
  list = rows,
  isYou = false,
}: { list?: readonly AdminSessionRow[]; isYou?: boolean } = {}) {
  const user = userEvent.setup();
  render(
    <AdminUserSessions
      userId="u-1"
      userLabel="Grace Hopper"
      rows={list}
      isYou={isYou}
    />,
  );
  return {
    user,
    signOutButton: () =>
      screen.getByRole("button", { name: "Sign out everywhere" }),
  };
}

describe("AdminUserSessions", () => {
  it("lists each session with its device and times", () => {
    setup();

    expect(screen.getByRole("heading", { name: "Sessions" })).toBeTruthy();
    expect(
      screen.getByText("Signed in on 2 devices or browsers."),
    ).toBeTruthy();
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain("Firefox on Windows");
    expect(items[0].textContent).toContain("Signed in 2026-12-30 09:15 UTC");
    expect(items[0].textContent).toContain("Last active 2027-01-01 10:30 UTC");
    expect(items[0].textContent).toContain("Expires 2027-01-08 12:00 UTC");
    const times = items[0].querySelectorAll("time");
    expect([...times].map((time) => time.getAttribute("dateTime"))).toEqual([
      "2026-12-30T09:15:00.000Z",
      "2027-01-01T10:30:00.000Z",
      "2027-01-08T12:00:00.000Z",
    ]);
  });

  it("says when the user is not signed in anywhere, with no button", () => {
    setup({ list: [] });

    expect(screen.getByText("Not signed in anywhere.")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Sign out everywhere" }),
    ).toBeNull();
  });

  it("offers no button on the admin's own account", () => {
    setup({ isYou: true });

    expect(screen.getByText(/This is your account/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Sign out everywhere" }),
    ).toBeNull();
  });

  it("asks for confirmation first, and can be cancelled", async () => {
    const { user, signOutButton } = setup();

    await user.click(signOutButton());

    expect(
      screen.getByRole("group", {
        name: "Confirm signing Grace Hopper out everywhere",
      }),
    ).toBeTruthy();
    expect(revokeUserSessions).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("group")).toBeNull();
    expect(signOutButton()).toBeTruthy();
    expect(revokeUserSessions).not.toHaveBeenCalled();
  });

  it("signs the user out everywhere on confirmation", async () => {
    revokeUserSessions.mockResolvedValue({ ok: true });
    const { user, signOutButton } = setup();

    await user.click(signOutButton());
    await user.click(
      screen.getByRole("button", { name: "Yes, sign out everywhere" }),
    );

    expect(revokeUserSessions).toHaveBeenCalledWith("u-1");
    expect(
      await screen.findByText("Grace Hopper is signed out everywhere."),
    ).toBeTruthy();
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("marks the confirm button busy while it runs", async () => {
    let resolve!: (value: unknown) => void;
    revokeUserSessions.mockReturnValue(new Promise((r) => (resolve = r)));
    const { user, signOutButton } = setup();

    await user.click(signOutButton());
    await user.click(
      screen.getByRole("button", { name: "Yes, sign out everywhere" }),
    );

    const busy = screen.getByRole("button", { name: "Signing out…" });
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect((busy as HTMLButtonElement).disabled).toBe(true);

    resolve({ ok: true });
    await waitFor(() =>
      expect(
        screen.getByText("Grace Hopper is signed out everywhere."),
      ).toBeTruthy(),
    );
  });

  it("shows the server's refusal", async () => {
    revokeUserSessions.mockResolvedValue({
      ok: false,
      error: "Only admins can do that.",
    });
    const { user, signOutButton } = setup();

    await user.click(signOutButton());
    await user.click(
      screen.getByRole("button", { name: "Yes, sign out everywhere" }),
    );

    expect(await screen.findByText("Only admins can do that.")).toBeTruthy();
    expect(
      (
        screen.getByRole("button", {
          name: "Yes, sign out everywhere",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  it("shows a generic message when the request fails", async () => {
    revokeUserSessions.mockRejectedValue(new Error("offline"));
    const { user, signOutButton } = setup();

    await user.click(signOutButton());
    await user.click(
      screen.getByRole("button", { name: "Yes, sign out everywhere" }),
    );

    expect(
      await screen.findByText("Something went wrong. Please try again."),
    ).toBeTruthy();
  });
});
