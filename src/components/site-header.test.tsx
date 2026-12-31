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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DeviceAccount } from "@/lib/device-accounts";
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

// The device-account server actions run on the server; tests drive their
// results. `loadPage` is a full page load, which jsdom cannot do.
const accountMocks = vi.hoisted(() => ({
  switchAccount: vi.fn(),
  signOutAccount: vi.fn(),
  loadPage: vi.fn(),
  accounts: null as unknown[] | null,
}));
vi.mock("@/app/device-accounts/actions", () => ({
  switchAccount: (...args: unknown[]) => accountMocks.switchAccount(...args),
  signOutAccount: (...args: unknown[]) => accountMocks.signOutAccount(...args),
}));
vi.mock("@/lib/page-navigation", () => ({
  loadPage: (...args: unknown[]) => accountMocks.loadPage(...args),
}));

/** Answers `GET /api/device-accounts` with `accountMocks.accounts`. */
const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
  const url = typeof input === "string" ? input : input.toString();
  if (url !== "/api/device-accounts") throw new Error(`unexpected ${url}`);
  if (!accountMocks.accounts) return new Response(null, { status: 401 });
  return Response.json({ accounts: accountMocks.accounts });
});

beforeEach(() => {
  vi.stubGlobal("fetch", fetchStub);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  mocks.session = { data: null, isPending: false };
  mocks.organizations = [];
  accountMocks.accounts = null;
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

describe("other signed-in accounts", () => {
  const current: DeviceAccount = {
    sessionId: "session-ada",
    name: "Ada Lovelace",
    email: "ada@example.test",
    image: null,
    current: true,
  };
  const grace: DeviceAccount = {
    sessionId: "session-grace",
    name: "Grace Hopper",
    email: "grace@example.test",
    image: null,
    current: false,
  };
  const alan: DeviceAccount = {
    sessionId: "session-alan",
    name: "",
    email: "alan@example.test",
    image: null,
    current: false,
  };

  async function openMenu(accounts: DeviceAccount[] | null) {
    accountMocks.accounts = accounts;
    signedIn(ada);
    const user = userEvent.setup();
    render(<SiteHeader />);
    const button = screen.getByRole("button", { name: /Ada Lovelace/ });
    await user.click(button);
    const menu = document.getElementById(
      button.getAttribute("aria-controls") as string,
    ) as HTMLElement;
    return { user, menu };
  }

  it("reads the accounts when the menu opens, with plain sign-out for one account", async () => {
    const { menu } = await openMenu([current]);

    await waitFor(() => expect(fetchStub).toHaveBeenCalledTimes(1));
    expect(within(menu).queryByText("Switch account")).toBeNull();
    expect(
      within(menu)
        .getByRole("link", { name: "Add another account" })
        .getAttribute("href"),
    ).toBe("/sign-in?addAccount=1");
    expect(within(menu).getByRole("button", { name: "Sign out" })).toBeTruthy();
  });

  it("still works when the accounts cannot be read", async () => {
    const { menu } = await openMenu(null);

    await waitFor(() => expect(fetchStub).toHaveBeenCalled());
    expect(within(menu).getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(
      within(menu).getByRole("link", { name: "Add another account" }),
    ).toBeTruthy();
  });

  it("lists the other accounts and offers signing out of one or all", async () => {
    const { menu } = await openMenu([current, grace, alan]);

    expect(await within(menu).findByText("Switch account")).toBeTruthy();
    const list = within(menu).getByRole("list", { name: "Other accounts" });
    expect(
      within(list).getByRole("button", {
        name: "Switch to Grace Hopper (grace@example.test)",
      }),
    ).toBeTruthy();
    expect(
      within(list).getByRole("button", {
        name: "Switch to alan@example.test (alan@example.test)",
      }),
    ).toBeTruthy();
    // The current account is not offered as a switch target.
    expect(within(list).queryByText("Ada Lovelace")).toBeNull();
    expect(
      within(menu).getByRole("button", { name: "Sign out of this account" }),
    ).toBeTruthy();
    expect(
      within(menu).getByRole("button", { name: "Sign out of all accounts" }),
    ).toBeTruthy();
    expect(within(menu).queryByRole("button", { name: "Sign out" })).toBeNull();
    // Three accounts is the limit, so no more can be added.
    expect(
      within(menu).queryByRole("link", { name: "Add another account" }),
    ).toBeNull();
    expect(within(menu).getByText(/up to 3 accounts/)).toBeTruthy();
  });

  it("switches by session id and reloads the dashboard", async () => {
    accountMocks.switchAccount.mockResolvedValue({ ok: true });
    const { user, menu } = await openMenu([current, grace]);

    await user.click(
      await within(menu).findByRole("button", { name: /Switch to Grace/ }),
    );

    await waitFor(() =>
      expect(accountMocks.loadPage).toHaveBeenCalledWith("/dashboard"),
    );
    expect(accountMocks.switchAccount).toHaveBeenCalledWith("session-grace");
  });

  it("shows why a switch failed and reads the list again", async () => {
    accountMocks.switchAccount.mockResolvedValue({
      ok: false,
      error: "That account is no longer signed in here.",
    });
    const { user, menu } = await openMenu([current, grace]);

    await user.click(
      await within(menu).findByRole("button", { name: /Switch to Grace/ }),
    );

    expect((await within(menu).findByRole("alert")).textContent).toBe(
      "That account is no longer signed in here.",
    );
    expect(accountMocks.loadPage).not.toHaveBeenCalled();
    expect(fetchStub).toHaveBeenCalledTimes(2);
  });

  it("shows an error when the switch request throws", async () => {
    accountMocks.switchAccount.mockRejectedValue(new Error("offline"));
    const { user, menu } = await openMenu([current, grace]);

    await user.click(
      await within(menu).findByRole("button", { name: /Switch to Grace/ }),
    );

    expect((await within(menu).findByRole("alert")).textContent).toBe(
      "Something went wrong. Try again.",
    );
    expect(accountMocks.loadPage).not.toHaveBeenCalled();
  });

  it("signs out of one other account", async () => {
    accountMocks.signOutAccount.mockResolvedValue({ ok: true });
    const { user, menu } = await openMenu([current, grace]);

    await user.click(
      await within(menu).findByRole("button", {
        name: "Sign out of grace@example.test",
      }),
    );

    await waitFor(() =>
      expect(accountMocks.signOutAccount).toHaveBeenCalledWith("session-grace"),
    );
    expect(signOut).not.toHaveBeenCalled();
  });

  it("signs out of this account only", async () => {
    accountMocks.signOutAccount.mockResolvedValue({ ok: true });
    const { user, menu } = await openMenu([current, grace]);

    await user.click(
      await within(menu).findByRole("button", {
        name: "Sign out of this account",
      }),
    );

    await waitFor(() =>
      expect(accountMocks.loadPage).toHaveBeenCalledWith("/dashboard"),
    );
    expect(accountMocks.signOutAccount).toHaveBeenCalledWith("session-ada");
    expect(signOut).not.toHaveBeenCalled();
  });

  it("signs out of all accounts through the auth client", async () => {
    signOut.mockResolvedValue({ data: { success: true }, error: null });
    const { user, menu } = await openMenu([current, grace]);

    await user.click(
      await within(menu).findByRole("button", {
        name: "Sign out of all accounts",
      }),
    );

    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(accountMocks.signOutAccount).not.toHaveBeenCalled();
  });
});
