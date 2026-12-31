// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DeviceAccount } from "@/lib/device-accounts";
import { DeviceAccountList } from "./device-account-list";

afterEach(cleanup);

const grace: DeviceAccount = {
  sessionId: "session-grace",
  name: "Grace Hopper",
  email: "grace@example.test",
  image: null,
  current: false,
};
const alan: DeviceAccount = {
  sessionId: "session-alan",
  name: "  ",
  email: "alan@example.test",
  image: null,
  current: false,
};

function renderList(
  accounts: DeviceAccount[],
  pendingId: string | null = null,
) {
  const onSwitch = vi.fn();
  const onSignOut = vi.fn();
  render(
    <DeviceAccountList
      accounts={accounts}
      pendingId={pendingId}
      onSwitch={onSwitch}
      onSignOut={onSignOut}
    />,
  );
  return { onSwitch, onSignOut };
}

describe("DeviceAccountList", () => {
  it("renders nothing without other accounts", () => {
    renderList([]);

    expect(screen.queryByRole("list")).toBeNull();
  });

  it("names each account in its buttons", () => {
    renderList([grace, alan]);

    const list = screen.getByRole("list", { name: "Other accounts" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(
      screen.getByRole("button", {
        name: "Switch to Grace Hopper (grace@example.test)",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Sign out of grace@example.test" }),
    ).toBeTruthy();
    // A blank name falls back to the email, shown once.
    expect(
      screen.getByRole("button", {
        name: "Switch to alan@example.test (alan@example.test)",
      }),
    ).toBeTruthy();
    expect(screen.getAllByText("alan@example.test")).toHaveLength(1);
    expect(screen.getByText("grace@example.test")).toBeTruthy();
  });

  it("passes the session id to switch and sign out", async () => {
    const user = userEvent.setup();
    const { onSwitch, onSignOut } = renderList([grace, alan]);

    await user.click(screen.getByRole("button", { name: /Switch to Grace/ }));
    await user.click(
      screen.getByRole("button", { name: "Sign out of alan@example.test" }),
    );

    expect(onSwitch).toHaveBeenCalledWith("session-grace");
    expect(onSignOut).toHaveBeenCalledWith("session-alan");
  });

  it("disables every button while an action runs", async () => {
    const user = userEvent.setup();
    const { onSwitch } = renderList([grace, alan], "session-grace");

    for (const button of screen.getAllByRole("button")) {
      expect(button.hasAttribute("disabled")).toBe(true);
    }
    await user.click(screen.getByRole("button", { name: /Switch to alan/ }));
    expect(onSwitch).not.toHaveBeenCalled();
  });
});
