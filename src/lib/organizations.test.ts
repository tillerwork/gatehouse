import { describe, expect, it } from "vitest";
import {
  activeOrganization,
  INVALID_ORGANIZATION,
  isSlugTaken,
  ORGANIZATION_NAME_MAX_LENGTH,
  ORGANIZATION_SLUG_MAX_LENGTH,
  organizationErrorMessage,
  slugify,
  validateNewOrganization,
  validateOrganizationName,
  validateOrganizationSlug,
} from "./organizations";

describe("slugify", () => {
  it.each([
    ["Acme", "acme"],
    ["Acme Labs, Inc.", "acme-labs-inc"],
    ["  Spaced   out  ", "spaced-out"],
    ["Café Zürich", "cafe-zurich"],
    ["R&D / Team 2", "r-d-team-2"],
    ["---", ""],
    ["日本", ""],
  ])("turns %j into %j", (name, slug) => {
    expect(slugify(name)).toBe(slug);
  });

  it("cuts long names to the maximum length without a trailing hyphen", () => {
    const slug = slugify(`${"a".repeat(ORGANIZATION_SLUG_MAX_LENGTH - 1)} b`);

    expect(slug.length).toBeLessThanOrEqual(ORGANIZATION_SLUG_MAX_LENGTH);
    expect(slug.endsWith("-")).toBe(false);
  });

  it("always suggests a valid slug when it suggests one", () => {
    for (const name of ["Acme Labs", "Ünïcödé Co", "x".repeat(100), "A1-B2"]) {
      const slug = slugify(name);
      expect(validateOrganizationSlug(slug)).toBeUndefined();
    }
  });
});

describe("validateOrganizationSlug", () => {
  it.each(["ab", "acme", "acme-labs", "team-2", "a".repeat(48)])(
    "accepts %j",
    (slug) => {
      expect(validateOrganizationSlug(slug)).toBeUndefined();
    },
  );

  it.each([
    "",
    "a",
    "a".repeat(49),
    "Acme",
    "acme labs",
    "acme_labs",
    "-acme",
    "acme-",
    "acme--labs",
    "../admin",
    "acme/admin",
  ])("refuses %j", (slug) => {
    expect(validateOrganizationSlug(slug)).toBeTypeOf("string");
  });
});

describe("validateOrganizationName", () => {
  it("needs a name that is not blank", () => {
    expect(validateOrganizationName("")).toBeTypeOf("string");
    expect(validateOrganizationName("   ")).toBeTypeOf("string");
    expect(validateOrganizationName("Acme")).toBeUndefined();
  });

  it("limits the length after trimming", () => {
    const longest = "a".repeat(ORGANIZATION_NAME_MAX_LENGTH);
    expect(validateOrganizationName(`  ${longest}  `)).toBeUndefined();
    expect(validateOrganizationName(`${longest}a`)).toBeTypeOf("string");
  });
});

describe("validateNewOrganization", () => {
  it("returns no errors for a valid organization", () => {
    expect(validateNewOrganization({ name: "Acme", slug: "acme" })).toEqual({});
  });

  it("returns an error per field", () => {
    const errors = validateNewOrganization({ name: "", slug: "Bad Slug" });

    expect(Object.keys(errors).sort()).toEqual(["name", "slug"]);
  });
});

describe("activeOrganization", () => {
  const orgs = [
    { id: "a", name: "A", slug: "a-org" },
    { id: "b", name: "B", slug: "b-org" },
  ];

  it("finds the active organization", () => {
    expect(activeOrganization(orgs, "b")?.name).toBe("B");
  });

  it("is null without an active id or when it is not in the list", () => {
    expect(activeOrganization(orgs, null)).toBeNull();
    expect(activeOrganization(orgs, undefined)).toBeNull();
    expect(activeOrganization(orgs, "gone")).toBeNull();
  });
});

describe("organization errors", () => {
  it("recognises a taken slug from either endpoint", () => {
    expect(isSlugTaken({ code: "ORGANIZATION_ALREADY_EXISTS" })).toBe(true);
    expect(isSlugTaken({ code: "ORGANIZATION_SLUG_ALREADY_TAKEN" })).toBe(true);
    expect(isSlugTaken({ code: "SOMETHING_ELSE" })).toBe(false);
    expect(isSlugTaken(null)).toBe(false);
  });

  it("explains known errors in plain words", () => {
    expect(
      organizationErrorMessage({ code: "ORGANIZATION_ALREADY_EXISTS" }),
    ).toMatch(/already taken/);
    expect(
      organizationErrorMessage({
        code: "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION",
      }),
    ).toMatch(/not a member/);
    expect(organizationErrorMessage({ status: 429 })).toMatch(/Too many/);
  });

  it("shows the server's reason for a refused name or slug", () => {
    expect(
      organizationErrorMessage({
        code: INVALID_ORGANIZATION,
        message: "Slug: Use lower-case letters.",
      }),
    ).toBe("Slug: Use lower-case letters.");
  });

  it("falls back to a generic message", () => {
    expect(organizationErrorMessage(null)).toBe(
      "Something went wrong. Please try again.",
    );
    expect(organizationErrorMessage({ code: "WHATEVER", message: "x" })).toBe(
      "Something went wrong. Please try again.",
    );
  });
});
