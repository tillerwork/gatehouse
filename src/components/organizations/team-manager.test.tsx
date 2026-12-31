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
import { TeamManager, type TeamManagerTeam } from "./team-manager";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// The real client would call the network; tests drive its result instead.
// What the server does with each request is proven in
// `src/lib/auth.teams.test.ts`.
const createTeam = vi.fn();
const updateTeam = vi.fn();
const removeTeam = vi.fn();
const addTeamMember = vi.fn();
const removeTeamMember = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    organization: {
      createTeam: (...args: unknown[]) => createTeam(...args),
      updateTeam: (...args: unknown[]) => updateTeam(...args),
      removeTeam: (...args: unknown[]) => removeTeam(...args),
      addTeamMember: (...args: unknown[]) => addTeamMember(...args),
      removeTeamMember: (...args: unknown[]) => removeTeamMember(...args),
    },
  },
}));

const ok = { data: {}, error: null };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const mia = { userId: "u-mia", name: "Mia", email: "mia@example.test" };
const omar = { userId: "u-omar", name: "Omar", email: "omar@example.test" };
const people = [mia, omar];

function setup({
  teams = [{ id: "t-1", name: "Support", members: [mia] }],
  canManage = true,
}: { teams?: TeamManagerTeam[]; canManage?: boolean } = {}) {
  const user = userEvent.setup();
  render(
    <TeamManager
      organizationId="org-1"
      organizationName="Acme Labs"
      teams={teams}
      people={people}
      canManage={canManage}
    />,
  );
  return { user };
}

describe("TeamManager for owners and admins", () => {
  it("lists teams with their members", () => {
    setup();
    expect(
      screen.getByRole("heading", { name: "Teams in Acme Labs" }),
    ).toBeTruthy();
    const team = screen.getByRole("listitem", { name: "Support" });
    const members = within(team).getByRole("list", {
      name: "Members of Support",
    });
    expect(members.textContent).toContain("Mia");
    expect(members.textContent).not.toContain("Omar");
  });

  it("creates a team with the trimmed name and refreshes the page", async () => {
    createTeam.mockResolvedValue(ok);
    const { user } = setup({ teams: [] });
    expect(screen.getByText("No teams yet.")).toBeTruthy();

    await user.type(screen.getByLabelText("New team name"), "  Engineering ");
    await user.click(screen.getByRole("button", { name: "Create team" }));

    expect(createTeam).toHaveBeenCalledWith({
      name: "Engineering",
      organizationId: "org-1",
    });
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(
      (screen.getByLabelText("New team name") as HTMLInputElement).value,
    ).toBe("");
  });

  it.each([
    ["a blank name", "   ", "Enter a name for the team."],
    ["a name that is too long", "x".repeat(65), "Use at most 64 characters."],
  ])("refuses %s without sending anything", async (_label, name, message) => {
    const { user } = setup({ teams: [] });

    await user.type(screen.getByLabelText("New team name"), name);
    await user.click(screen.getByRole("button", { name: "Create team" }));

    expect(createTeam).not.toHaveBeenCalled();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(message);
    expect(alert.contains(document.activeElement)).toBe(true);
  });

  it("renames a team", async () => {
    updateTeam.mockResolvedValue(ok);
    const { user } = setup();

    await user.click(screen.getByRole("button", { name: "Rename Support" }));
    const field = screen.getByLabelText("New name for Support");
    await user.clear(field);
    await user.type(field, " Customer Care ");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(updateTeam).toHaveBeenCalledWith({
      teamId: "t-1",
      data: { name: "Customer Care", organizationId: "org-1" },
    });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("asks for a second click before deleting a team, and can be cancelled", async () => {
    removeTeam.mockResolvedValue(ok);
    const { user } = setup();

    await user.click(screen.getByRole("button", { name: "Delete Support" }));
    expect(removeTeam).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(
      screen.queryByRole("button", { name: "Yes, delete Support" }),
    ).toBeNull();

    await user.click(screen.getByRole("button", { name: "Delete Support" }));
    await user.click(
      screen.getByRole("button", { name: "Yes, delete Support" }),
    );

    expect(removeTeam).toHaveBeenCalledWith({
      teamId: "t-1",
      organizationId: "org-1",
    });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("offers only organization members who are not in the team, and adds one", async () => {
    addTeamMember.mockResolvedValue(ok);
    const { user } = setup();

    const select = screen.getByLabelText("Add to Support") as HTMLSelectElement;
    const options = [...select.options].map((option) => option.textContent);
    expect(options).toEqual(["Choose a member", "Omar (omar@example.test)"]);
    const add = screen.getByRole("button", { name: "Add" });
    expect(add).toHaveProperty("disabled", true);

    await user.selectOptions(select, "u-omar");
    await user.click(add);

    expect(addTeamMember).toHaveBeenCalledWith({
      teamId: "t-1",
      userId: "u-omar",
      organizationId: "org-1",
    });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("removes a member from a team", async () => {
    removeTeamMember.mockResolvedValue(ok);
    const { user } = setup();

    await user.click(
      screen.getByRole("button", { name: "Remove Mia from Support" }),
    );

    expect(removeTeamMember).toHaveBeenCalledWith({
      teamId: "t-1",
      userId: "u-mia",
      organizationId: "org-1",
    });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("shows the server's refusal in an alert and moves focus to it", async () => {
    addTeamMember.mockResolvedValue({
      data: null,
      error: {
        status: 400,
        code: "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION",
        message: "User is not a member of the organization",
      },
    });
    const { user } = setup();

    await user.selectOptions(screen.getByLabelText("Add to Support"), "u-omar");
    await user.click(screen.getByRole("button", { name: "Add" }));

    const alert = await screen.findByRole("alert");
    await waitFor(() =>
      expect(alert.textContent).toBe(
        "That person is not a member of this organization.",
      ),
    );
    expect(alert.contains(document.activeElement)).toBe(true);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows a generic message when the request throws", async () => {
    createTeam.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user } = setup({ teams: [] });

    await user.type(screen.getByLabelText("New team name"), "Ops");
    await user.click(screen.getByRole("button", { name: "Create team" }));

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Something went wrong. Please try again.",
      ),
    );
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("TeamManager for members", () => {
  it("shows the teams they are in without any controls", () => {
    setup({ canManage: false });

    expect(screen.getByRole("listitem", { name: "Support" })).toBeTruthy();
    expect(screen.queryByLabelText("New team name")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("says so when they are in no team", () => {
    setup({ canManage: false, teams: [] });
    expect(
      screen.getByText("You are not in any team in this organization."),
    ).toBeTruthy();
  });
});
