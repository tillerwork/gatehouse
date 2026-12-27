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
import { type MemberListRow, MemberList } from "./member-list";

// The actions are server code; tests drive their result instead. What they
// allow is proven in `src/app/settings/organizations/actions.test.ts` and
// `src/lib/auth.roles.test.ts`.
const removeMember = vi.fn();
const updateMemberRole = vi.fn();
const transferOwnership = vi.fn();
vi.mock("@/app/settings/organizations/actions", () => ({
  removeMember: (...args: unknown[]) => removeMember(...args),
  updateMemberRole: (...args: unknown[]) => updateMemberRole(...args),
  transferOwnership: (...args: unknown[]) => transferOwnership(...args),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const all = { remove: true, changeRole: true, transferOwnership: true };
const none = { remove: false, changeRole: false, transferOwnership: false };

const rows: MemberListRow[] = [
  {
    id: "m-owner",
    name: "Olive",
    email: "olive@example.test",
    role: "owner",
    isYou: true,
    actions: none,
  },
  {
    id: "m-mia",
    name: "Mia",
    email: "mia@example.test",
    role: "member",
    isYou: false,
    actions: all,
  },
];

function setup(list: MemberListRow[] = rows) {
  const user = userEvent.setup();
  render(<MemberList organizationName="Acme" rows={list} />);
  const row = (id: string) =>
    within(document.querySelector<HTMLElement>(`[data-member="${id}"]`)!);
  return { user, row };
}

describe("MemberList", () => {
  it("lists members with their role and marks the viewer", () => {
    const { row } = setup();

    expect(
      screen.getByRole("heading", { name: "Members of Acme" }),
    ).toBeTruthy();
    expect(row("m-owner").getByText("You")).toBeTruthy();
    expect(row("m-owner").getByText("olive@example.test · Owner")).toBeTruthy();
    expect(row("m-mia").getByText("mia@example.test · Member")).toBeTruthy();
  });

  it("shows no buttons on rows the viewer cannot act on", () => {
    const { row } = setup();

    expect(row("m-owner").queryAllByRole("button")).toEqual([]);
    expect(row("m-owner").queryByRole("combobox")).toBeNull();
  });

  it("shows only the actions the viewer is allowed", () => {
    const { row } = setup([{ ...rows[1], actions: { ...none, remove: true } }]);

    expect(
      row("m-mia")
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Remove"]);
    expect(row("m-mia").queryByRole("combobox")).toBeNull();
  });

  it("saves a new role", async () => {
    updateMemberRole.mockResolvedValue({ ok: true });
    const { user, row } = setup();
    const save = row("m-mia").getByRole("button", {
      name: "Save role for Mia",
    });
    expect((save as HTMLButtonElement).disabled).toBe(true);

    await user.selectOptions(
      row("m-mia").getByLabelText("Role for Mia"),
      "admin",
    );
    await user.click(save);

    expect(updateMemberRole).toHaveBeenCalledWith("m-mia", "admin");
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Mia is now an admin.",
      ),
    );
  });

  it("asks before removing and only removes on confirm", async () => {
    removeMember.mockResolvedValue({ ok: true });
    const { user, row } = setup();

    await user.click(row("m-mia").getByRole("button", { name: "Remove Mia" }));
    expect(removeMember).not.toHaveBeenCalled();
    expect(screen.getByText("Remove Mia from Acme?")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Remove Mia from Acme?")).toBeNull();

    await user.click(row("m-mia").getByRole("button", { name: "Remove Mia" }));
    await user.click(screen.getByRole("button", { name: "Yes, remove" }));

    expect(removeMember).toHaveBeenCalledWith("m-mia");
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Mia was removed."),
    );
  });

  it("asks before transferring ownership", async () => {
    transferOwnership.mockResolvedValue({ ok: true });
    const { user, row } = setup();

    await user.click(
      row("m-mia").getByRole("button", { name: "Make Mia the owner" }),
    );
    expect(transferOwnership).not.toHaveBeenCalled();
    expect(
      screen.getByText("Make Mia the owner of Acme? You will become an admin."),
    ).toBeTruthy();

    await user.click(
      screen.getByRole("button", { name: "Yes, transfer ownership" }),
    );

    expect(transferOwnership).toHaveBeenCalledWith("m-mia");
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Mia is now the owner.",
      ),
    );
  });

  it("shows the server's refusal", async () => {
    removeMember.mockResolvedValue({
      ok: false,
      error: "Your role in this organization doesn't allow that.",
    });
    const { user, row } = setup();

    await user.click(row("m-mia").getByRole("button", { name: "Remove Mia" }));
    await user.click(screen.getByRole("button", { name: "Yes, remove" }));

    expect(
      await screen.findByText(
        "Your role in this organization doesn't allow that.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("");
  });
});
