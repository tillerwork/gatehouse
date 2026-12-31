// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PendingInvitationRow } from "@/lib/pending-invitations";
import { PendingInvitationList } from "./pending-invitation-list";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// The real client would call the network; tests drive its result instead.
// What the server does with the request is proven in
// `src/lib/auth.pending-invitations.test.ts`.
const cancelInvitation = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    organization: {
      cancelInvitation: (...args: unknown[]) => cancelInvitation(...args),
    },
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const rows: PendingInvitationRow[] = [
  {
    id: "inv-1",
    email: "ann@example.test",
    role: "Admin",
    invitedBy: "Olive Owner (olive@example.test)",
    expiresAt: "2027-01-02T15:00:00.000Z",
    expires: "Expires Jan 2, 2027, 3:00 PM UTC",
    expired: false,
  },
  {
    id: "inv-2",
    email: "bob@example.test",
    role: "Member",
    invitedBy: "Olive Owner (olive@example.test)",
    expiresAt: "2026-12-30T15:00:00.000Z",
    expires: "Expired Dec 30, 2026, 3:00 PM UTC",
    expired: true,
  },
];

function setup(list: readonly PendingInvitationRow[] = rows) {
  const user = userEvent.setup();
  render(<PendingInvitationList organizationName="Acme Labs" rows={list} />);
  return {
    user,
    cancelButton: (email: string) =>
      screen.getByRole("button", {
        name: `Cancel the invitation for ${email}`,
      }),
  };
}

describe("PendingInvitationList", () => {
  it("lists each invitation with its email, role, inviter and expiry", () => {
    setup();

    expect(
      screen.getByRole("heading", { name: "Pending invitations to Acme Labs" }),
    ).toBeTruthy();
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain("ann@example.test");
    expect(items[0].textContent).toContain(
      "Admin · Invited by Olive Owner (olive@example.test)",
    );
    const time = items[0].querySelector("time");
    expect(time?.getAttribute("dateTime")).toBe("2027-01-02T15:00:00.000Z");
    expect(time?.textContent).toBe("Expires Jan 2, 2027, 3:00 PM UTC");
  });

  it("marks expired invitations", () => {
    setup();

    const [fresh, stale] = screen.getAllByRole("listitem");
    expect(fresh.textContent).not.toContain("Expired");
    expect(stale.textContent).toContain("Expired");
    expect(stale.textContent).toContain("Expired Dec 30, 2026, 3:00 PM UTC");
  });

  it("says when there are no pending invitations", () => {
    setup([]);

    expect(screen.getByText("No pending invitations.")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("asks for confirmation before cancelling, and can be kept", async () => {
    const { user, cancelButton } = setup();

    await user.click(cancelButton("ann@example.test"));

    expect(
      screen.getByRole("group", {
        name: "Confirm cancelling the invitation for ann@example.test",
      }),
    ).toBeTruthy();
    expect(cancelInvitation).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Keep it" }));

    expect(screen.queryByRole("group")).toBeNull();
    expect(cancelButton("ann@example.test")).toBeTruthy();
    expect(cancelInvitation).not.toHaveBeenCalled();
  });

  it("cancels on confirmation and refreshes the page", async () => {
    cancelInvitation.mockResolvedValue({
      data: { id: "inv-1", status: "canceled" },
      error: null,
    });
    const { user, cancelButton } = setup();

    await user.click(cancelButton("ann@example.test"));
    await user.click(screen.getByRole("button", { name: "Yes, cancel it" }));

    expect(cancelInvitation).toHaveBeenCalledWith({ invitationId: "inv-1" });
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it("can cancel an expired invitation", async () => {
    cancelInvitation.mockResolvedValue({ data: {}, error: null });
    const { user, cancelButton } = setup();

    await user.click(cancelButton("bob@example.test"));
    await user.click(screen.getByRole("button", { name: "Yes, cancel it" }));

    expect(cancelInvitation).toHaveBeenCalledWith({ invitationId: "inv-2" });
  });

  it("marks the confirm button busy and disables the others while cancelling", async () => {
    let resolve!: (value: unknown) => void;
    cancelInvitation.mockReturnValue(new Promise((r) => (resolve = r)));
    const { user, cancelButton } = setup();

    await user.click(cancelButton("ann@example.test"));
    await user.click(screen.getByRole("button", { name: "Yes, cancel it" }));

    const busy = screen.getByRole("button", { name: "Cancelling…" });
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    expect(
      (cancelButton("bob@example.test") as HTMLButtonElement).disabled,
    ).toBe(true);

    resolve({ data: {}, error: null });
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it("shows the server's refusal and does not refresh", async () => {
    cancelInvitation.mockResolvedValue({
      data: null,
      error: {
        status: 403,
        code: "YOU_ARE_NOT_ALLOWED_TO_CANCEL_THIS_INVITATION",
      },
    });
    const { user, cancelButton } = setup();

    await user.click(cancelButton("ann@example.test"));
    await user.click(screen.getByRole("button", { name: "Yes, cancel it" }));

    expect(
      await screen.findByText("Only owners and admins can cancel invitations."),
    ).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
    expect(
      (
        screen.getByRole("button", {
          name: "Yes, cancel it",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  it("shows a generic message when the request fails", async () => {
    cancelInvitation.mockRejectedValue(new Error("offline"));
    const { user, cancelButton } = setup();

    await user.click(cancelButton("ann@example.test"));
    await user.click(screen.getByRole("button", { name: "Yes, cancel it" }));

    expect(
      await screen.findByText("Something went wrong. Please try again."),
    ).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });
});
