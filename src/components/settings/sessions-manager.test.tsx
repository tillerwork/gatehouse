// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionRow } from "@/lib/session-list";
import { SessionsManager } from "./sessions-manager";

// The server actions have their own tests against a real database.
const revokeSession = vi.fn();
const revokeOtherSessions = vi.fn();
vi.mock("@/app/settings/sessions/actions", () => ({
  revokeSession: (...args: unknown[]) => revokeSession(...args),
  revokeOtherSessions: (...args: unknown[]) => revokeOtherSessions(...args),
}));

const CURRENT: SessionRow = {
  id: "s-current",
  device: "Firefox on Windows",
  createdAt: "2026-12-26T17:30:00.000Z",
  createdLabel: "Dec 26, 2026, 5:30 PM UTC",
  current: true,
};
const PHONE: SessionRow = {
  id: "s-phone",
  device: "Safari on iOS",
  createdAt: "2026-12-20T08:05:00.000Z",
  createdLabel: "Dec 20, 2026, 8:05 AM UTC",
  current: false,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup(rows: SessionRow[]) {
  const user = userEvent.setup();
  render(<SessionsManager rows={rows} />);
  return { user };
}

/** The list item for the session whose device is `device`. */
function item(device: string) {
  const row = screen
    .getAllByRole("listitem")
    .find((li) => li.textContent?.includes(device));
  if (!row) throw new Error(`no row for ${device}`);
  return within(row);
}

describe("SessionsManager", () => {
  it("shows the device, sign-in time and this-device marker", () => {
    setup([CURRENT, PHONE]);

    const current = item("Firefox on Windows");
    expect(current.getByText("This device")).toBeTruthy();
    expect(current.queryByRole("button")).toBeNull();
    expect(
      current.getByText(CURRENT.createdLabel).getAttribute("datetime"),
    ).toBe(CURRENT.createdAt);

    const phone = item("Safari on iOS");
    expect(phone.queryByText("This device")).toBeNull();
    expect(
      phone.getByRole("button", { name: /Revoke Safari on iOS/ }),
    ).toBeTruthy();
  });

  it("revokes one session", async () => {
    revokeSession.mockResolvedValue({ ok: true });
    const { user } = setup([CURRENT, PHONE]);

    await user.click(
      screen.getByRole("button", { name: /Revoke Safari on iOS/ }),
    );

    expect(revokeSession).toHaveBeenCalledWith("s-phone");
    expect(revokeOtherSessions).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("");
  });

  it("signs out all other sessions", async () => {
    revokeOtherSessions.mockResolvedValue({ ok: true });
    const { user } = setup([CURRENT, PHONE]);

    await user.click(
      screen.getByRole("button", { name: "Sign out all other sessions" }),
    );

    expect(revokeOtherSessions).toHaveBeenCalledOnce();
    expect(revokeSession).not.toHaveBeenCalled();
  });

  it("offers no bulk action when this is the only session", () => {
    setup([CURRENT]);

    expect(
      screen.queryByRole("button", { name: "Sign out all other sessions" }),
    ).toBeNull();
  });

  it("shows a refusal from the server", async () => {
    revokeSession.mockResolvedValue({
      ok: false,
      error: "That session has already ended or isn't yours.",
    });
    const { user } = setup([CURRENT, PHONE]);

    await user.click(
      screen.getByRole("button", { name: /Revoke Safari on iOS/ }),
    );

    expect((await screen.findByRole("alert")).textContent).toBe(
      "That session has already ended or isn't yours.",
    );
  });

  it("shows a generic error when the action throws", async () => {
    revokeOtherSessions.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user } = setup([CURRENT, PHONE]);

    await user.click(
      screen.getByRole("button", { name: "Sign out all other sessions" }),
    );

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Something went wrong. Please try again.",
    );
  });

  it("disables the buttons while a request is pending", async () => {
    let resolve!: (value: unknown) => void;
    revokeSession.mockReturnValue(new Promise((r) => (resolve = r)));
    const { user } = setup([CURRENT, PHONE]);

    await user.click(
      screen.getByRole("button", { name: /Revoke Safari on iOS/ }),
    );

    expect(screen.getByText("Revoking…")).toBeTruthy();
    for (const button of screen.getAllByRole("button")) {
      expect(button).toHaveProperty("disabled", true);
    }
    resolve({ ok: true });
    await screen.findByText("Revoke");
  });
});
