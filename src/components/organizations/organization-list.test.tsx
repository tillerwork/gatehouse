// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrganizationList } from "./organization-list";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// The real client would call the network; tests drive its result instead.
const setActive = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    organization: { setActive: (...args: unknown[]) => setActive(...args) },
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const organizations = [
  { id: "org-1", name: "Acme", slug: "acme", active: true },
  { id: "org-2", name: "Globex", slug: "globex", active: false },
];

describe("OrganizationList", () => {
  it("says so when the user has no organization", () => {
    render(<OrganizationList organizations={[]} />);

    expect(screen.getByText(/not in any organization yet/)).toBeTruthy();
  });

  it("marks the active organization and offers Switch on the others", () => {
    render(<OrganizationList organizations={organizations} />);

    const [acme, globex] = screen.getAllByRole("listitem");
    expect(acme.getAttribute("aria-current")).toBe("true");
    expect(within(acme).getByText("Active")).toBeTruthy();
    expect(within(acme).queryByRole("button")).toBeNull();
    expect(globex.getAttribute("aria-current")).toBeNull();
    expect(
      within(globex).getByRole("button", { name: "Switch to Globex" }),
    ).toBeTruthy();
  });

  it("switches the active organization and refreshes the page", async () => {
    setActive.mockResolvedValue({ data: {}, error: null });
    const user = userEvent.setup();
    render(<OrganizationList organizations={organizations} />);

    await user.click(screen.getByRole("button", { name: "Switch to Globex" }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(setActive).toHaveBeenCalledWith({ organizationId: "org-2" });
  });

  it("shows an error when switching fails", async () => {
    setActive.mockResolvedValue({
      data: null,
      error: { status: 400, code: "ORGANIZATION_NOT_FOUND" },
    });
    const user = userEvent.setup();
    render(<OrganizationList organizations={organizations} />);

    await user.click(screen.getByRole("button", { name: "Switch to Globex" }));

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "That organization no longer exists.",
      ),
    );
    expect(refresh).not.toHaveBeenCalled();
  });
});
