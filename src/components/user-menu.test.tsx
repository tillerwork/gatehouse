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
import type { DeviceAccount } from "@/lib/multi-session";
import { UserMenu } from "./user-menu";

const push = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh }),
}));

const mocks = vi.hoisted(() => ({
  accounts: [] as DeviceAccount[],
  listFails: false,
  switchAccount: vi.fn(),
  signOutAccount: vi.fn(),
  signOut: vi.fn(),
}));

// The server actions are proven in `session.multi-session.test.ts`; here
// they answer with what each test sets.
vi.mock("@/app/actions/accounts", () => ({
  listSignedInAccounts: async () => {
    if (mocks.listFails) throw new Error("offline");
    return mocks.accounts;
  },
  switchAccount: (...args: unknown[]) => mocks.switchAccount(...args),
  signOutAccount: (...args: unknown[]) => mocks.signOutAccount(...args),
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: { signOut: (...args: unknown[]) => mocks.signOut(...args) },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.accounts = [];
  mocks.listFails = false;
});

const ADA: DeviceAccount = {
  sessionId: "session-ada",
  name: "Ada Lovelace",
  email: "ada@example.test",
  image: null,
  current: true,
};
const BOB: DeviceAccount = {
  sessionId: "session-bob",
  name: "Bob Babbage",
  email: "bob@example.test",
  image: null,
  current: false,
};
const CY: DeviceAccount = {
  sessionId: "session-cy",
  name: "Cy Hopper",
  email: "cy@example.test",
  image: null,
  current: false,
};

async function openMenu(onSessionChange = vi.fn()) {
  const user = userEvent.setup();
  render(
    <UserMenu
      user={{ name: ADA.name, email: ADA.email, image: null }}
      onSessionChange={onSessionChange}
    />,
  );
  await user.click(screen.getByRole("button", { name: /account menu/ }));
  return { user, onSessionChange };
}

describe("UserMenu with one account", () => {
  it("offers to add another account and a plain sign-out", async () => {
    mocks.accounts = [ADA];
    await openMenu();

    const add = await screen.findByRole("link", {
      name: "Add another account",
    });
    expect(add.getAttribute("href")).toBe("/sign-in?addAccount=1");
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(screen.queryByText("Other accounts")).toBeNull();
    expect(screen.queryByRole("button", { name: /Switch to/ })).toBeNull();
  });

  it("still offers sign-out when the accounts cannot be loaded", async () => {
    mocks.listFails = true;
    await openMenu();

    expect(
      await screen.findByRole("link", { name: "Add another account" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });
});

describe("UserMenu with several accounts", () => {
  it("lists the other accounts in a labelled list", async () => {
    mocks.accounts = [ADA, BOB];
    await openMenu();

    const list = await screen.findByRole("list", { name: "Other accounts" });
    const buttons = within(list).getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0].textContent).toContain("Switch to Bob Babbage");
    expect(buttons[0].textContent).toContain("bob@example.test");
  });

  it("switches by session id, then reloads the session and the page", async () => {
    mocks.accounts = [ADA, BOB];
    mocks.switchAccount.mockResolvedValue({ ok: true });
    const { user, onSessionChange } = await openMenu();

    await user.click(
      await screen.findByRole("button", { name: /Switch to Bob Babbage/ }),
    );

    expect(mocks.switchAccount).toHaveBeenCalledWith("session-bob");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
    expect(onSessionChange).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalled();
  });

  it("explains a failed switch and drops that account from the list", async () => {
    mocks.accounts = [ADA, BOB];
    mocks.switchAccount.mockResolvedValue({
      ok: false,
      error: "That account is no longer signed in here. Sign in to it again.",
    });
    const { user, onSessionChange } = await openMenu();

    await user.click(
      await screen.findByRole("button", { name: /Switch to Bob Babbage/ }),
    );

    expect((await screen.findByRole("alert")).textContent).toMatch(
      /no longer signed in here/,
    );
    expect(screen.queryByRole("button", { name: /Switch to Bob/ })).toBeNull();
    expect(onSessionChange).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("signs out of the current account only", async () => {
    mocks.accounts = [ADA, BOB];
    mocks.signOutAccount.mockResolvedValue({ ok: true });
    const { user, onSessionChange } = await openMenu();

    await user.click(
      await screen.findByRole("button", { name: "Sign out of Ada Lovelace" }),
    );

    expect(mocks.signOutAccount).toHaveBeenCalledWith("session-ada");
    expect(mocks.signOut).not.toHaveBeenCalled();
    await waitFor(() => expect(onSessionChange).toHaveBeenCalled());
  });

  it("signs out of every account", async () => {
    mocks.accounts = [ADA, BOB];
    mocks.signOut.mockResolvedValue({ data: {}, error: null });
    const { user } = await openMenu();

    await user.click(
      await screen.findByRole("button", { name: "Sign out of all accounts" }),
    );

    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(mocks.signOutAccount).not.toHaveBeenCalled();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
  });

  it("stops offering to add accounts at the limit", async () => {
    mocks.accounts = [ADA, BOB, CY];
    await openMenu();

    expect(
      await screen.findByText(/signed in to 3 accounts at once/),
    ).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "Add another account" }),
    ).toBeNull();
    expect(
      screen
        .getAllByRole("button", { name: /Switch to/ })
        .map((b) => b.textContent),
    ).toEqual([
      "Switch to Bob Babbagebob@example.test",
      "Switch to Cy Hoppercy@example.test",
    ]);
  });
});
