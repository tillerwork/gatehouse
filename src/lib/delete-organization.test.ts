import { describe, expect, it } from "vitest";
import {
  NOT_ALLOWED_TO_DELETE,
  NOT_A_MEMBER,
  canDeleteOrganization,
  deleteOrganizationErrorMessage,
  slugConfirmationMatches,
} from "./delete-organization";

describe("canDeleteOrganization", () => {
  it("lets owners delete", () => {
    expect(canDeleteOrganization("owner")).toBe(true);
    expect(canDeleteOrganization("admin,owner")).toBe(true);
  });

  it.each(["admin", "member", "", null, undefined, "superuser"])(
    "does not let %j delete",
    (role) => {
      expect(canDeleteOrganization(role)).toBe(false);
    },
  );
});

describe("slugConfirmationMatches", () => {
  it("matches the exact slug, ignoring surrounding spaces", () => {
    expect(slugConfirmationMatches("acme-labs", "acme-labs")).toBe(true);
    expect(slugConfirmationMatches("  acme-labs ", "acme-labs")).toBe(true);
  });

  it.each(["", "acme", "acme-labs-2", "Acme-Labs", "acme labs", "Acme Labs"])(
    "does not match %j",
    (typed) => {
      expect(slugConfirmationMatches(typed, "acme-labs")).toBe(false);
    },
  );

  it("never matches an empty slug", () => {
    expect(slugConfirmationMatches("", "")).toBe(false);
    expect(slugConfirmationMatches("  ", "")).toBe(false);
  });
});

describe("deleteOrganizationErrorMessage", () => {
  it.each([
    [{ status: 429 }, "Too many attempts. Wait a moment and try again."],
    [
      { status: 401 },
      "Your session has ended. Sign in again to delete the organization.",
    ],
    [
      { status: 403, code: NOT_ALLOWED_TO_DELETE },
      "Only an owner can delete this organization.",
    ],
    [
      { status: 400, code: NOT_A_MEMBER },
      "You are no longer a member of this organization.",
    ],
    [{ status: 500 }, "Something went wrong. Please try again."],
    [null, "Something went wrong. Please try again."],
  ])("maps %j", (error, message) => {
    expect(deleteOrganizationErrorMessage(error)).toBe(message);
  });
});
