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
import { OrganizationSwitcher } from "./organization-switcher";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// The real client would call the network; tests drive its results instead.
// That Better Auth stores the active organization on the session and
// refuses one the user is not a member of is proven in
// `src/lib/auth.organizations.test.ts`.
type Organization = { id: string; name: string; slug: string };
const mocks = vi.hoisted(() => ({
  organizations: null as Organization[] | null,
  setActive: vi.fn(),
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    useListOrganizations: () => ({ data: mocks.organizations }),
    organization: {
      setActive: (...args: unknown[]) => mocks.setActive(...args),
    },
  },
}));

const acme = { id: "org-1", name: "Acme", slug: "acme" };
const globex = { id: "org-2", name: "Globex", slug: "globex" };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.organizations = null;
});

function setup(activeOrganizationId: string | null = acme.id) {
  mocks.organizations = [acme, globex];
  const user = userEvent.setup();
  render(<OrganizationSwitcher activeOrganizationId={activeOrganizationId} />);
  const button = screen.getByRole("button", { name: /^Organization:/ });
  const menu = () =>
    document.getElementById(
      button.getAttribute("aria-controls") as string,
    ) as HTMLElement;
  return { user, button, menu };
}

describe("OrganizationSwitcher", () => {
  it("renders nothing while loading or without organizations", () => {
    const { container, rerender } = render(
      <OrganizationSwitcher activeOrganizationId={null} />,
    );
    expect(container.innerHTML).toBe("");

    mocks.organizations = [];
    rerender(<OrganizationSwitcher activeOrganizationId={null} />);
    expect(container.innerHTML).toBe("");
  });

  it("shows the active organization on the button", () => {
    const { button } = setup(globex.id);

    expect(button.getAttribute("aria-label")).toBe("Organization: Globex");
    expect(button.textContent).toContain("Globex");
  });

  it("asks to choose when no organization is active", () => {
    const { button } = setup(null);

    expect(button.getAttribute("aria-label")).toBe("Organization: none chosen");
    expect(button.textContent).toContain("Choose organization");
  });

  it("lists the organizations, marks the active one and links to settings", async () => {
    const { user, button, menu } = setup();
    expect(button.getAttribute("aria-expanded")).toBe("false");

    await user.click(button);

    expect(button.getAttribute("aria-expanded")).toBe("true");
    const items = within(menu()).getAllByRole("button");
    expect(items.map((item) => item.textContent)).toEqual(["Acme✓", "Globex"]);
    expect(items[0].getAttribute("aria-current")).toBe("true");
    expect(items[1].getAttribute("aria-current")).toBeNull();
    expect(
      within(menu())
        .getByRole("link", { name: "Manage organizations" })
        .getAttribute("href"),
    ).toBe("/settings/organizations");
  });

  it("switches the active organization and refreshes the page", async () => {
    mocks.setActive.mockResolvedValue({ data: globex, error: null });
    const { user, button, menu } = setup();
    await user.click(button);

    await user.click(within(menu()).getByRole("button", { name: "Globex" }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(mocks.setActive).toHaveBeenCalledWith({ organizationId: globex.id });
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("does not call the server for the organization already active", async () => {
    const { user, button, menu } = setup();
    await user.click(button);

    await user.click(within(menu()).getByRole("button", { name: /Acme/ }));

    expect(mocks.setActive).not.toHaveBeenCalled();
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("stays open and shows an error when switching fails", async () => {
    mocks.setActive.mockResolvedValue({
      data: null,
      error: { status: 403, code: "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION" },
    });
    const { user, button, menu } = setup();
    await user.click(button);

    await user.click(within(menu()).getByRole("button", { name: "Globex" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "You are not a member of that organization.",
    );
    expect(refresh).not.toHaveBeenCalled();
    expect(button.getAttribute("aria-expanded")).toBe("true");
  });

  it("closes on Escape and returns focus to the button", async () => {
    const { user, button } = setup();
    await user.click(button);

    await user.keyboard("{Escape}");

    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
  });

  it("closes on a click outside", async () => {
    const { user, button } = setup();
    await user.click(button);

    await user.click(document.body);

    expect(button.getAttribute("aria-expanded")).toBe("false");
  });
});
