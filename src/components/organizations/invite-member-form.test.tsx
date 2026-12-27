// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InviteMemberForm } from "./invite-member-form";

// The real client would call the network; tests drive its result instead.
// What Better Auth does with the request (who may invite, the email) is
// proven in `src/lib/auth.invitations.test.ts`.
const inviteMember = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    organization: {
      inviteMember: (...args: unknown[]) => inviteMember(...args),
    },
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup() {
  const user = userEvent.setup();
  render(<InviteMemberForm organizationId="org-1" organizationName="Acme" />);
  return {
    user,
    email: () => screen.getByLabelText<HTMLInputElement>("Email"),
    role: () => screen.getByLabelText<HTMLSelectElement>("Role"),
    submit: () =>
      user.click(screen.getByRole("button", { name: "Send invitation" })),
  };
}

describe("InviteMemberForm", () => {
  it("names the organization and offers member and admin, not owner", () => {
    const { role } = setup();

    expect(
      screen.getByRole("heading", { name: "Invite people to Acme" }),
    ).toBeTruthy();
    const options = Array.from(role().options).map((option) => option.value);
    expect(options).toEqual(["member", "admin"]);
    expect(role().value).toBe("member");
  });

  it("checks the email before sending and focuses it", async () => {
    const { user, email, submit } = setup();
    await user.type(email(), "not-an-email");

    await submit();

    expect(inviteMember).not.toHaveBeenCalled();
    expect(email().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(email());
  });

  it("sends the invitation for the organization with the chosen role", async () => {
    inviteMember.mockResolvedValue({ data: { id: "inv-1" }, error: null });
    const { user, email, role, submit } = setup();
    await user.type(email(), "  new@example.test ");
    await user.selectOptions(role(), "admin");

    await submit();

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Invitation sent to new@example.test.",
      ),
    );
    expect(inviteMember).toHaveBeenCalledWith({
      email: "new@example.test",
      role: "admin",
      organizationId: "org-1",
    });
    expect(email().value).toBe("");
    expect(role().value).toBe("member");
  });

  it("shows why the server refused", async () => {
    inviteMember.mockResolvedValue({
      data: null,
      error: {
        status: 403,
        code: "YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION",
      },
    });
    const { user, email, submit } = setup();
    await user.type(email(), "new@example.test");

    await submit();

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Only owners and admins can invite people to this organization.",
      ),
    );
    expect(screen.getByRole("status").textContent).toBe("");
    expect(email().value).toBe("new@example.test");
  });

  it("puts an invalid-email answer on the email field", async () => {
    inviteMember.mockResolvedValue({
      data: null,
      error: { status: 400, code: "INVALID_EMAIL" },
    });
    const { user, email, submit } = setup();
    await user.type(email(), "a@b.c");

    await submit();

    await waitFor(() => expect(document.activeElement).toBe(email()));
    expect(email().getAttribute("aria-invalid")).toBe("true");
  });

  it("shows a generic message when the request fails", async () => {
    inviteMember.mockRejectedValue(new Error("network down"));
    const { user, email, submit } = setup();
    await user.type(email(), "new@example.test");

    await submit();

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Something went wrong. Please try again.",
      ),
    );
  });
});
