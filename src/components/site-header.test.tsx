// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SiteHeader } from "./site-header";

const push = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh }),
}));

// The real client would call the network; tests drive its results instead.
type SessionUser = {
  name: string;
  email: string;
  image?: string | null;
  role?: string | null;
};
type SessionState = {
  data: {
    user: SessionUser;
    session: { activeOrganizationId?: string | null };
  } | null;
  isPending: boolean;
};
type Organization = { id: string; name: string; slug: string };
const mocks = vi.hoisted(() => ({
  session: { data: null, isPending: false } as SessionState,
  organizations: [] as Organization[],
  signOut: vi.fn(),
}));
const signOut = mocks.signOut;
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    useSession: () => mocks.session,
    signOut: (...args: unknown[]) => mocks.signOut(...args),
    useListOrganizations: () => ({
      data: mocks.organizations,
      isPending: false,
    }),
    organization: { setActive: vi.fn() },
  },
}));

// The menu lists this browser's accounts through server actions; tests
// drive them instead of calling the server.
vi.mock("@/app/actions/accounts", () => ({
  listSignedInAccounts: async () => [],
  switchAccount: vi.fn(),
  signOutAccount: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.session = { data: null, isPending: false };
  mocks.organizations = [];
});

function signedIn(
  user: SessionUser,
  activeOrganizationId: string | null = null,
) {
  mocks.session = {
    data: { user, session: { activeOrganizationId } },
    isPending: false,
  } satisfies SessionState;
}

const ada = { name: "Ada Lovelace", email: "ada@example.test", image: null };

describe("SiteHeader", () => {
  it("links the site name to the home page", () => {
    render(<SiteHeader />);

    expect(
      screen.getByRole("link", { name: "Gatehouse" }).getAttribute("href"),
    ).toBe("/");
  });

  it("shows a Sign in link and no account menu when signed out", () => {
    render(<SiteHeader />);

    expect(
      screen.getByRole("link", { name: "Sign in" }).getAttribute("href"),
    ).toBe("/sign-in");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText("Sign out")).toBeNull();
  });

  it("shows a placeholder, not the Sign in link, while the session loads", () => {
    mocks.session = { data: null, isPending: true };
    render(<SiteHeader />);

    expect(screen.getByTestId("session-pending")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  it("shows the user's name and initials when signed in without an image", () => {
    signedIn(ada);
    render(<SiteHeader />);

    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
    expect(screen.getByTestId("user-label").textContent).toBe("Ada Lovelace");
    expect(screen.getByTestId("avatar-initials").textContent).toBe("AL");
    expect(document.querySelector("img")).toBeNull();
  });

  it("shows the email when the user has no name", () => {
    signedIn({ name: "", email: "grace@example.test" });
    render(<SiteHeader />);

    expect(screen.getByTestId("user-label").textContent).toBe(
      "grace@example.test",
    );
    expect(screen.getByTestId("avatar-initials").textContent).toBe("G");
  });

  it("shows the avatar image when present and falls back to initials if it fails", () => {
    const image = "https://avatars.githubusercontent.com/u/1?v=4";
    signedIn({ ...ada, image });
    render(<SiteHeader />);

    const img = document.querySelector("img") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe(image);
    expect(img.getAttribute("alt")).toBe("");
    expect(img.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(screen.queryByTestId("avatar-initials")).toBeNull();

    fireEvent.error(img);

    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByTestId("avatar-initials").textContent).toBe("AL");
  });

  it("shows no organization switcher for a user without organizations", () => {
    signedIn(ada);
    render(<SiteHeader />);

    expect(screen.queryByRole("button", { name: /Organization/ })).toBeNull();
  });

  it("shows the organization switcher with the active organization", () => {
    mocks.organizations = [
      { id: "org-1", name: "Acme", slug: "acme" },
      { id: "org-2", name: "Globex", slug: "globex" },
    ];
    signedIn(ada, "org-2");
    render(<SiteHeader />);

    expect(
      screen.getByRole("button", { name: "Organization: Globex" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /Ada Lovelace/ })).toBeTruthy();
  });

  it("never renders an unsafe avatar URL", () => {
    signedIn({ ...ada, image: "javascript:alert(1)" });
    render(<SiteHeader />);

    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByTestId("avatar-initials")).toBeTruthy();
  });
});

describe("account menu", () => {
  function setup() {
    signedIn(ada);
    const user = userEvent.setup();
    render(<SiteHeader />);
    const button = screen.getByRole("button", { name: /Ada Lovelace/ });
    return { user, button };
  }

  it("is closed until the button is clicked", async () => {
    const { user, button } = setup();

    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("link", { name: "Dashboard" })).toBeNull();

    await user.click(button);

    expect(button.getAttribute("aria-expanded")).toBe("true");
    const menu = document.getElementById(
      button.getAttribute("aria-controls") as string,
    ) as HTMLElement;
    expect(
      within(menu)
        .getByRole("link", { name: "Dashboard" })
        .getAttribute("href"),
    ).toBe("/dashboard");
    expect(
      within(menu).getByRole("link", { name: "Settings" }).getAttribute("href"),
    ).toBe("/settings");
    expect(within(menu).getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(within(menu).getByText("ada@example.test")).toBeTruthy();
  });

  it("has no Admin link for a user without the admin role", async () => {
    const { user, button } = setup();
    await user.click(button);

    expect(screen.queryByRole("link", { name: "Admin" })).toBeNull();
  });

  it("links an app admin to the admin area", async () => {
    signedIn({ ...ada, role: "admin" });
    const user = userEvent.setup();
    render(<SiteHeader />);
    await user.click(screen.getByRole("button", { name: /Ada Lovelace/ }));

    expect(
      screen.getByRole("link", { name: "Admin" }).getAttribute("href"),
    ).toBe("/admin");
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

  it("signs out through the auth client and returns to the home page", async () => {
    signOut.mockResolvedValue({ data: { success: true }, error: null });
    const { user, button } = setup();
    await user.click(button);

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("stays put and shows an error when sign-out fails", async () => {
    signOut.mockResolvedValue({
      data: null,
      error: { status: 500, message: "boom" },
    });
    const { user, button } = setup();
    await user.click(button);

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Could not sign out. Try again.",
    );
    expect(push).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Sign out" }).hasAttribute("disabled"),
    ).toBe(false);
  });

  it("shows an error when the sign-out request throws", async () => {
    signOut.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user, button } = setup();
    await user.click(button);

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });
});
