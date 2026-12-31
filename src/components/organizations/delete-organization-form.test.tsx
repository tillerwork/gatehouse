// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeleteOrganizationForm } from "./delete-organization-form";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// The real client would call the network; tests drive its result instead.
// What the server does with the request is proven in
// `src/lib/auth.delete-organization.test.ts`.
const deleteOrganization = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    organization: {
      delete: (...args: unknown[]) => deleteOrganization(...args),
    },
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup() {
  const user = userEvent.setup();
  render(
    <DeleteOrganizationForm
      organizationId="org-1"
      organizationName="Acme Labs"
      organizationSlug="acme-labs"
    />,
  );
  return {
    user,
    field: () =>
      screen.getByLabelText("Type acme-labs to confirm") as HTMLInputElement,
    button: () =>
      screen.getByRole("button", {
        name: /delete organization|deleting organization/i,
      }) as HTMLButtonElement,
  };
}

describe("DeleteOrganizationForm", () => {
  it("names the organization and keeps the button disabled until the slug is typed", async () => {
    const { user, field, button } = setup();
    expect(
      screen.getByRole("heading", { name: "Delete Acme Labs" }),
    ).toBeTruthy();
    expect(field().getAttribute("autocomplete")).toBe("off");
    expect(button().disabled).toBe(true);

    await user.type(field(), "acme-lab");
    expect(button().disabled).toBe(true);

    await user.type(field(), "s");
    expect(button().disabled).toBe(false);
  });

  it.each(["Acme Labs", "ACME-LABS", "acme-labs-2", "acme"])(
    "sends nothing when %j is typed, even if the form is submitted",
    async (typed) => {
      const { user, field, button } = setup();

      await user.type(field(), `${typed}{Enter}`);

      expect(button().disabled).toBe(true);
      expect(deleteOrganization).not.toHaveBeenCalled();
      expect(refresh).not.toHaveBeenCalled();
    },
  );

  it("deletes the organization once the slug matches and refreshes the page", async () => {
    deleteOrganization.mockResolvedValue({
      data: { id: "org-1" },
      error: null,
    });
    const { user, field, button } = setup();

    await user.type(field(), " acme-labs ");
    await user.click(button());

    expect(deleteOrganization).toHaveBeenCalledTimes(1);
    expect(deleteOrganization).toHaveBeenCalledWith({
      organizationId: "org-1",
    });
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it("marks the button busy and locks the field while deleting", async () => {
    let resolve!: (value: unknown) => void;
    deleteOrganization.mockReturnValue(new Promise((r) => (resolve = r)));
    const { user, field, button } = setup();

    await user.type(field(), "acme-labs");
    await user.click(button());

    const busy = screen.getByRole("button", { name: "Deleting organization…" });
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(busy).toHaveProperty("disabled", true);
    expect(field().disabled).toBe(true);

    await user.click(busy);
    expect(deleteOrganization).toHaveBeenCalledTimes(1);

    resolve({ data: { id: "org-1" }, error: null });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("shows the server's refusal in an alert and moves focus to it", async () => {
    deleteOrganization.mockResolvedValue({
      data: null,
      error: {
        status: 403,
        code: "YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_ORGANIZATION",
        message: "You are not allowed to delete this organization",
      },
    });
    const { user, field, button } = setup();

    await user.type(field(), "acme-labs");
    await user.click(button());

    const alert = await screen.findByRole("alert");
    await waitFor(() =>
      expect(alert.textContent).toBe(
        "Only an owner can delete this organization.",
      ),
    );
    expect(alert.contains(document.activeElement)).toBe(true);
    expect(refresh).not.toHaveBeenCalled();
    expect(button().disabled).toBe(false);
  });

  it("shows a generic message when the request throws", async () => {
    deleteOrganization.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user, field, button } = setup();

    await user.type(field(), "acme-labs");
    await user.click(button());

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Something went wrong. Please try again.",
      ),
    );
    expect(refresh).not.toHaveBeenCalled();
  });
});
