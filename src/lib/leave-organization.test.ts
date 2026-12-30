import { describe, expect, it } from "vitest";
import {
  ONLY_OWNER_MESSAGE,
  canLeaveOrganization,
  leaveOrganizationErrorMessage,
} from "./leave-organization";

describe("canLeaveOrganization", () => {
  it("lets members and admins leave", () => {
    expect(canLeaveOrganization({ role: "member", ownerCount: 1 })).toBe(true);
    expect(canLeaveOrganization({ role: "admin", ownerCount: 1 })).toBe(true);
    expect(canLeaveOrganization({ role: "admin,member", ownerCount: 1 })).toBe(
      true,
    );
  });

  it("keeps the only owner, whatever other roles they have", () => {
    expect(canLeaveOrganization({ role: "owner", ownerCount: 1 })).toBe(false);
    expect(canLeaveOrganization({ role: "admin,owner", ownerCount: 1 })).toBe(
      false,
    );
  });

  it("lets an owner leave when there is another owner", () => {
    expect(canLeaveOrganization({ role: "owner", ownerCount: 2 })).toBe(true);
  });
});

describe("leaveOrganizationErrorMessage", () => {
  it("tells the only owner to hand ownership over first", () => {
    expect(
      leaveOrganizationErrorMessage({
        status: 400,
        code: "YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER",
        message: "You cannot leave the organization as the only owner",
      }),
    ).toBe(ONLY_OWNER_MESSAGE);
    expect(ONLY_OWNER_MESSAGE).toMatch(/owner first/);
  });

  it("explains a membership that is already gone", () => {
    expect(
      leaveOrganizationErrorMessage({ status: 400, code: "MEMBER_NOT_FOUND" }),
    ).toBe("You are no longer a member of this organization.");
  });

  it("handles rate limits, ended sessions and anything else", () => {
    expect(leaveOrganizationErrorMessage({ status: 429 })).toMatch(/Too many/);
    expect(leaveOrganizationErrorMessage({ status: 401 })).toMatch(
      /session has ended/,
    );
    expect(leaveOrganizationErrorMessage({ status: 500 })).toBe(
      "Something went wrong. Please try again.",
    );
    expect(leaveOrganizationErrorMessage(null)).toBe(
      "Something went wrong. Please try again.",
    );
  });
});
