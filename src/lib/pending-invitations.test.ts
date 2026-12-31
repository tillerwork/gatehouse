import { describe, expect, it } from "vitest";
import {
  FORMER_MEMBER_LABEL,
  type OrganizationInvitation,
  cancelInvitationErrorMessage,
  canManageInvitations,
  toPendingInvitationRows,
} from "./pending-invitations";

const now = new Date("2027-01-01T12:00:00Z");

function invitation(
  overrides: Partial<OrganizationInvitation> = {},
): OrganizationInvitation {
  return {
    id: "inv-1",
    email: "ann@example.test",
    role: "member",
    status: "pending",
    inviterId: "user-owner",
    expiresAt: new Date("2027-01-02T15:00:00Z"),
    createdAt: new Date("2026-12-31T15:00:00Z"),
    ...overrides,
  };
}

const inviters = new Map([
  ["user-owner", { name: "Olive Owner", email: "olive@example.test" }],
  ["user-nameless", { name: "  ", email: "nameless@example.test" }],
]);

describe("canManageInvitations", () => {
  it("is true for owners and admins", () => {
    expect(canManageInvitations("owner")).toBe(true);
    expect(canManageInvitations("admin")).toBe(true);
    expect(canManageInvitations("member,admin")).toBe(true);
  });

  it("is false for members, unknown roles and no role", () => {
    expect(canManageInvitations("member")).toBe(false);
    expect(canManageInvitations("guest")).toBe(false);
    expect(canManageInvitations("")).toBe(false);
    expect(canManageInvitations(null)).toBe(false);
    expect(canManageInvitations(undefined)).toBe(false);
  });
});

describe("toPendingInvitationRows", () => {
  it("shows the email, role, inviter and expiry", () => {
    const [row] = toPendingInvitationRows([invitation({ role: "admin" })], {
      inviters,
      now,
    });

    expect(row).toEqual({
      id: "inv-1",
      email: "ann@example.test",
      role: "Admin",
      invitedBy: "Olive Owner (olive@example.test)",
      expiresAt: "2027-01-02T15:00:00.000Z",
      expires: "Expires Jan 2, 2027, 3:00 PM UTC",
      expired: false,
    });
  });

  it("marks an invitation past its expiry as expired", () => {
    const [row] = toPendingInvitationRows(
      [invitation({ expiresAt: new Date("2027-01-01T11:59:00Z") })],
      { inviters, now },
    );

    expect(row.expired).toBe(true);
    expect(row.expires).toBe("Expired Jan 1, 2027, 11:59 AM UTC");
  });

  it("counts an invitation expiring right now as expired", () => {
    const [row] = toPendingInvitationRows([invitation({ expiresAt: now })], {
      inviters,
      now,
    });

    expect(row.expired).toBe(true);
  });

  it("keeps only pending invitations", () => {
    const rows = toPendingInvitationRows(
      [
        invitation({ id: "pending", status: "pending" }),
        invitation({ id: "accepted", status: "accepted" }),
        invitation({ id: "rejected", status: "rejected" }),
        invitation({ id: "canceled", status: "canceled" }),
      ],
      { inviters, now },
    );

    expect(rows.map((row) => row.id)).toEqual(["pending"]);
  });

  it("lists the newest first", () => {
    const rows = toPendingInvitationRows(
      [
        invitation({ id: "old", createdAt: new Date("2026-12-30T00:00:00Z") }),
        invitation({ id: "new", createdAt: new Date("2026-12-31T20:00:00Z") }),
        invitation({ id: "mid", createdAt: new Date("2026-12-31T00:00:00Z") }),
      ],
      { inviters, now },
    );

    expect(rows.map((row) => row.id)).toEqual(["new", "mid", "old"]);
  });

  it("shows only the email when the inviter has no name", () => {
    const [row] = toPendingInvitationRows(
      [invitation({ inviterId: "user-nameless" })],
      { inviters, now },
    );

    expect(row.invitedBy).toBe("nameless@example.test");
  });

  it("says so when the inviter is no longer a member", () => {
    const [row] = toPendingInvitationRows(
      [invitation({ inviterId: "user-gone" })],
      { inviters, now },
    );

    expect(row.invitedBy).toBe(FORMER_MEMBER_LABEL);
  });

  it("returns no rows for no invitations", () => {
    expect(toPendingInvitationRows([], { inviters, now })).toEqual([]);
  });
});

describe("cancelInvitationErrorMessage", () => {
  it("explains a refused role", () => {
    expect(
      cancelInvitationErrorMessage({
        status: 403,
        code: "YOU_ARE_NOT_ALLOWED_TO_CANCEL_THIS_INVITATION",
      }),
    ).toBe("Only owners and admins can cancel invitations.");
  });

  it("explains an invitation that is gone", () => {
    expect(
      cancelInvitationErrorMessage({
        status: 400,
        code: "INVITATION_NOT_FOUND",
      }),
    ).toMatch(/no longer exists/);
  });

  it("asks to wait after too many attempts", () => {
    expect(cancelInvitationErrorMessage({ status: 429 })).toMatch(
      /Too many attempts/,
    );
  });

  it("falls back to a generic message without leaking the server's", () => {
    expect(
      cancelInvitationErrorMessage({
        status: 500,
        code: "SOMETHING_ELSE",
        message: "stack trace here",
      }),
    ).toBe("Something went wrong. Please try again.");
    expect(cancelInvitationErrorMessage(null)).toBe(
      "Something went wrong. Please try again.",
    );
  });
});
