// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LeaveOrganization } from "./leave-organization";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// The real client would call the network; tests drive its result instead.
// What the server does with the request is proven in
// `src/lib/auth.leave-organization.test.ts`.
const leave = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    organization: { leave: (...args: unknown[]) => leave(...args) },
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup(canLeave = true) {
  const user = userEvent.setup();
  render(
    <LeaveOrganization
      organizationId="org-1"
      organizationName="Acme Labs"
      canLeave={canLeave}
    />,
  );
  return {
    user,
    leaveButton: () =>
      screen.getByRole("button", { name: "Leave organization" }),
  };
}

describe("LeaveOrganization", () => {
  it("asks for confirmation before leaving, and can be cancelled", async () => {
    const { user, leaveButton } = setup();
    expect(
      screen.getByRole("heading", { name: "Leave Acme Labs" }),
    ).toBeTruthy();

    await user.click(leaveButton());

    expect(
      screen.getByRole("group", { name: "Confirm leaving Acme Labs" }),
    ).toBeTruthy();
    expect(
      screen.getByText("Leave Acme Labs? This cannot be undone."),
    ).toBeTruthy();
    expect(leave).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("group")).toBeNull();
    expect(leaveButton()).toBeTruthy();
    expect(leave).not.toHaveBeenCalled();
  });

  it("leaves the organization on confirmation and refreshes the page", async () => {
    leave.mockResolvedValue({ data: { id: "member-1" }, error: null });
    const { user, leaveButton } = setup();

    await user.click(leaveButton());
    await user.click(screen.getByRole("button", { name: "Yes, leave" }));

    expect(leave).toHaveBeenCalledWith({ organizationId: "org-1" });
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it("marks the confirm button busy while leaving", async () => {
    let resolve!: (value: unknown) => void;
    leave.mockReturnValue(new Promise((r) => (resolve = r)));
    const { user, leaveButton } = setup();

    await user.click(leaveButton());
    await user.click(screen.getByRole("button", { name: "Yes, leave" }));

    const busy = screen.getByRole("button", { name: "Leaving…" });
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(busy).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveProperty(
      "disabled",
      true,
    );

    resolve({ data: { id: "member-1" }, error: null });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("disables the button for the only owner and says why", async () => {
    const { user, leaveButton } = setup(false);

    const button = leaveButton();
    expect(button).toHaveProperty("disabled", true);
    const reason = document.getElementById(
      button.getAttribute("aria-describedby") ?? "",
    );
    expect(reason?.textContent).toBe(
      "You are the only owner. Make another member an owner first, then you can leave.",
    );

    await user.click(button);
    expect(screen.queryByRole("group")).toBeNull();
    expect(leave).not.toHaveBeenCalled();
  });

  it("shows the server's refusal in an alert and moves focus to it", async () => {
    leave.mockResolvedValue({
      data: null,
      error: {
        status: 400,
        code: "YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER",
        message: "You cannot leave the organization as the only owner",
      },
    });
    const { user, leaveButton } = setup();

    await user.click(leaveButton());
    await user.click(screen.getByRole("button", { name: "Yes, leave" }));

    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(alert.textContent).toMatch(/only owner/));
    expect(alert.contains(document.activeElement)).toBe(true);
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Yes, leave" })).toHaveProperty(
      "disabled",
      false,
    );
  });

  it("shows a generic message when the request throws", async () => {
    leave.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user, leaveButton } = setup();

    await user.click(leaveButton());
    await user.click(screen.getByRole("button", { name: "Yes, leave" }));

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Something went wrong. Please try again.",
      ),
    );
    expect(refresh).not.toHaveBeenCalled();
  });
});
