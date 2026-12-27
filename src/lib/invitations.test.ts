import { describe, expect, it } from "vitest";
import {
  canInvite,
  INVITABLE_ROLES,
  INVITATION_TTL_SECONDS,
  invitationErrorMessage,
  invitationPath,
  invitationURL,
  roleLabel,
  validateInvite,
} from "./invitations";

describe("invitation links", () => {
  it("point at /invitations/<id> on the app's origin", () => {
    expect(invitationPath("abc123")).toBe("/invitations/abc123");
    expect(invitationURL("http://localhost:3000", "abc123")).toBe(
      "http://localhost:3000/invitations/abc123",
    );
  });

  it("escape the id so it cannot change the path", () => {
    expect(invitationPath("../admin?x=1")).toBe(
      "/invitations/..%2Fadmin%3Fx%3D1",
    );
    expect(invitationURL("https://app.example", "a/b")).toBe(
      "https://app.example/invitations/a%2Fb",
    );
  });

  it("ignore a path on the base URL", () => {
    expect(invitationURL("https://app.example/some/page", "id1")).toBe(
      "https://app.example/invitations/id1",
    );
  });
});

describe("INVITATION_TTL_SECONDS", () => {
  it("is 48 hours", () => {
    expect(INVITATION_TTL_SECONDS).toBe(172_800);
  });
});

describe("canInvite", () => {
  it("is true for owners and admins only", () => {
    expect(canInvite("owner")).toBe(true);
    expect(canInvite("admin")).toBe(true);
    expect(canInvite("member")).toBe(false);
    expect(canInvite("")).toBe(false);
    expect(canInvite(null)).toBe(false);
    expect(canInvite(undefined)).toBe(false);
  });

  it("reads several roles stored as a list", () => {
    expect(canInvite("member,admin")).toBe(true);
    expect(canInvite("member, owner")).toBe(true);
    expect(canInvite("member,viewer")).toBe(false);
  });

  it("does not match look-alikes", () => {
    expect(canInvite("administrator")).toBe(false);
    expect(canInvite("Owner")).toBe(false);
  });
});

describe("roleLabel", () => {
  it("names the built-in roles", () => {
    expect(roleLabel("owner")).toBe("Owner");
    expect(roleLabel("admin")).toBe("Admin");
    expect(roleLabel("member")).toBe("Member");
  });

  it("joins several roles and keeps unknown ones as they are", () => {
    expect(roleLabel("admin,member")).toBe("Admin, Member");
    expect(roleLabel("billing")).toBe("billing");
  });
});

describe("validateInvite", () => {
  it("accepts an email with a role the form offers", () => {
    for (const role of INVITABLE_ROLES) {
      expect(validateInvite({ email: "a@example.test", role })).toEqual({});
    }
  });

  it("does not offer the owner role", () => {
    expect(INVITABLE_ROLES).toEqual(["member", "admin"]);
    expect(validateInvite({ email: "a@example.test", role: "owner" })).toEqual({
      role: "Choose a role.",
    });
  });

  it("refuses a missing or malformed email", () => {
    expect(validateInvite({ email: "", role: "member" }).email).toBeTruthy();
    expect(
      validateInvite({ email: "not-an-email", role: "member" }).email,
    ).toBeTruthy();
  });
});

describe("invitationErrorMessage", () => {
  it("explains the errors people can run into", () => {
    expect(
      invitationErrorMessage({
        code: "YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION",
      }),
    ).toBe("Only owners and admins can invite people to this organization.");
    expect(invitationErrorMessage({ code: "INVITATION_NOT_FOUND" })).toMatch(
      /expired/,
    );
    expect(
      invitationErrorMessage({
        code: "YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION",
      }),
    ).toBe("This invitation was sent to a different email address.");
    expect(
      invitationErrorMessage({
        code: "USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION",
      }),
    ).toMatch(/already a member/);
  });

  it("says to wait when rate limited", () => {
    expect(invitationErrorMessage({ status: 429 })).toBe(
      "Too many attempts. Wait a moment and try again.",
    );
  });

  it("falls back to a generic message without leaking server text", () => {
    expect(
      invitationErrorMessage({ code: "SOMETHING_ELSE", message: "db down" }),
    ).toBe("Something went wrong. Please try again.");
    expect(invitationErrorMessage(null)).toBe(
      "Something went wrong. Please try again.",
    );
  });
});
