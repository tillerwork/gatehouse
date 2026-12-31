import { describe, expect, it } from "vitest";
import {
  canEditOrganization,
  NOT_A_MEMBER,
  NOT_ALLOWED_TO_UPDATE,
  organizationDetailsChanges,
  organizationDetailsErrorMessage,
  slugWillChange,
} from "@/lib/organization-details";

describe("canEditOrganization", () => {
  it.each([
    ["owner", true],
    ["admin", true],
    ["member", false],
    ["member,admin", true],
    ["stranger", false],
    [null, false],
    [undefined, false],
  ])("is %s for %j", (role, expected) => {
    expect(canEditOrganization(role)).toBe(expected);
  });
});

describe("slugWillChange", () => {
  it("is true only for a new, non-empty slug", () => {
    expect(slugWillChange("acme", "acme")).toBe(false);
    expect(slugWillChange("acme", "")).toBe(false);
    expect(slugWillChange("acme", "acme-labs")).toBe(true);
  });
});

describe("organizationDetailsChanges", () => {
  const current = { name: "Acme", slug: "acme" };

  it("is empty when nothing changed, ignoring spaces around the name", () => {
    expect(
      organizationDetailsChanges(current, { name: "  Acme ", slug: "acme" }),
    ).toEqual({});
  });

  it("sends only the name when only the name changed", () => {
    expect(
      organizationDetailsChanges(current, {
        name: " Acme Labs ",
        slug: "acme",
      }),
    ).toEqual({ name: "Acme Labs" });
  });

  it("sends only the slug when only the slug changed", () => {
    expect(
      organizationDetailsChanges(current, { name: "Acme", slug: "acme-labs" }),
    ).toEqual({ slug: "acme-labs" });
  });

  it("sends both when both changed", () => {
    expect(
      organizationDetailsChanges(current, { name: "Beta", slug: "beta" }),
    ).toEqual({ name: "Beta", slug: "beta" });
  });
});

describe("organizationDetailsErrorMessage", () => {
  it.each([
    [{ status: 401 }, "Your session has ended"],
    [{ status: 403, code: NOT_ALLOWED_TO_UPDATE }, "Only owners and admins"],
    [{ status: 400, code: NOT_A_MEMBER }, "no longer a member"],
    [
      { status: 400, code: "ORGANIZATION_SLUG_ALREADY_TAKEN" },
      "That slug is already taken",
    ],
    [
      {
        status: 400,
        code: "INVALID_ORGANIZATION",
        message: "Name: Enter a name for the organization.",
      },
      "Name: Enter a name for the organization.",
    ],
    [{ status: 429 }, "Too many attempts"],
    [null, "Something went wrong"],
  ])("explains %j", (error, text) => {
    expect(organizationDetailsErrorMessage(error)).toContain(text);
  });
});
