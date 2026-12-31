import { describe, expect, it } from "vitest";
import {
  INVALID_TEAM_NAME,
  TEAM_NAME_MAX_LENGTH,
  TEAMS_OPTIONS,
  canManageTeams,
  normalizeTeamName,
  teamErrorMessage,
  validateTeamName,
} from "./teams";

describe("validateTeamName", () => {
  it("accepts names of 1 to the maximum characters after trimming", () => {
    expect(validateTeamName("A")).toBeUndefined();
    expect(validateTeamName("  Support  ")).toBeUndefined();
    expect(validateTeamName("x".repeat(TEAM_NAME_MAX_LENGTH))).toBeUndefined();
    expect(
      validateTeamName(` ${"x".repeat(TEAM_NAME_MAX_LENGTH)} `),
    ).toBeUndefined();
  });

  it.each(["", "   ", "\t\n"])("refuses the blank name %j", (name) => {
    expect(validateTeamName(name)).toBe("Enter a name for the team.");
  });

  it("refuses names that are too long", () => {
    expect(validateTeamName("x".repeat(TEAM_NAME_MAX_LENGTH + 1))).toBe(
      `Use at most ${TEAM_NAME_MAX_LENGTH} characters.`,
    );
  });

  it.each([undefined, null, 42, {}, ["Support"]])(
    "refuses the non-string %j",
    (name) => {
      expect(validateTeamName(name)).toBe("Enter a name for the team.");
    },
  );
});

describe("normalizeTeamName", () => {
  it("trims the name", () => {
    expect(normalizeTeamName("  Customer Care \n")).toBe("Customer Care");
  });
});

describe("TEAMS_OPTIONS", () => {
  it("turns teams on with no default team and the last team removable", () => {
    expect(TEAMS_OPTIONS).toEqual({
      enabled: true,
      defaultTeam: { enabled: false },
      allowRemovingAllTeams: true,
    });
  });
});

describe("canManageTeams", () => {
  it.each(["owner", "admin", "member,admin"])(
    "lets %j manage teams",
    (role) => {
      expect(canManageTeams(role)).toBe(true);
    },
  );

  it.each(["member", "", null, undefined, "guest"])(
    "does not let %j manage teams",
    (role) => {
      expect(canManageTeams(role)).toBe(false);
    },
  );
});

describe("teamErrorMessage", () => {
  it.each([
    [{ status: 429 }, "Too many attempts. Wait a moment and try again."],
    [{ status: 401 }, "Your session has ended. Sign in again to manage teams."],
    [
      { status: 400, code: INVALID_TEAM_NAME, message: "Use at most 64." },
      "Use at most 64.",
    ],
    [
      { status: 400, code: "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION" },
      "That person is not a member of this organization.",
    ],
    [{ status: 400, code: "TEAM_NOT_FOUND" }, "This team no longer exists."],
    [
      {
        status: 403,
        code: "YOU_ARE_NOT_ALLOWED_TO_CREATE_TEAMS_IN_THIS_ORGANIZATION",
      },
      "Only owners and admins can manage teams.",
    ],
    [
      { status: 400, code: "USER_IS_NOT_A_MEMBER_OF_THE_TEAM" },
      "That person is not in this team.",
    ],
    [
      { status: 500, code: "SOMETHING_ELSE" },
      "Something went wrong. Please try again.",
    ],
    [null, "Something went wrong. Please try again."],
  ])("maps %j", (error, message) => {
    expect(teamErrorMessage(error)).toBe(message);
  });
});
