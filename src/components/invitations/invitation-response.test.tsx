// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InvitationResponse } from "./invitation-response";

const push = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));

// The real client would call the network; tests drive its result instead.
// Who may accept or decline is proven in `src/lib/auth.invitations.test.ts`.
const acceptInvitation = vi.fn();
const rejectInvitation = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    organization: {
      acceptInvitation: (...args: unknown[]) => acceptInvitation(...args),
      rejectInvitation: (...args: unknown[]) => rejectInvitation(...args),
    },
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup() {
  const user = userEvent.setup();
  render(<InvitationResponse invitationId="inv-1" organizationName="Acme" />);
  return {
    user,
    join: () => user.click(screen.getByRole("button", { name: "Join Acme" })),
    decline: () => user.click(screen.getByRole("button", { name: "Decline" })),
  };
}

describe("InvitationResponse", () => {
  it("accepts and opens the organizations page", async () => {
    acceptInvitation.mockResolvedValue({ data: {}, error: null });
    const { join } = setup();

    await join();

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/settings/organizations"),
    );
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(acceptInvitation).toHaveBeenCalledWith({ invitationId: "inv-1" });
    expect(rejectInvitation).not.toHaveBeenCalled();
  });

  it("declines and says so, without leaving the page", async () => {
    rejectInvitation.mockResolvedValue({ data: {}, error: null });
    const { decline } = setup();

    await decline();

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "You declined the invitation to Acme.",
      ),
    );
    expect(rejectInvitation).toHaveBeenCalledWith({ invitationId: "inv-1" });
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("explains an expired invitation and stays put", async () => {
    acceptInvitation.mockResolvedValue({
      data: null,
      error: { status: 400, code: "INVITATION_NOT_FOUND" },
    });
    const { join } = setup();

    await join();

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "This invitation has expired or is no longer valid. Ask for a new one.",
      ),
    );
    expect(push).not.toHaveBeenCalled();
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Join Acme" })
        .disabled,
    ).toBe(false);
  });

  it("explains an invitation for another address", async () => {
    acceptInvitation.mockResolvedValue({
      data: null,
      error: {
        status: 403,
        code: "YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION",
      },
    });
    const { join } = setup();

    await join();

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "This invitation was sent to a different email address.",
      ),
    );
  });

  it("shows a generic message when the request fails", async () => {
    rejectInvitation.mockRejectedValue(new Error("network down"));
    const { decline } = setup();

    await decline();

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Something went wrong. Please try again.",
      ),
    );
  });
});
