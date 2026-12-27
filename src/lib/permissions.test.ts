import { describe, expect, it } from "vitest";
import {
  ASSIGNABLE_ROLES,
  type Permissions,
  isOwner,
  memberActions,
  parseRoles,
  roleHasPermission,
  roles,
  statement,
} from "./permissions";

describe("statement", () => {
  it("is Better Auth's defaults plus the owner-only ownership transfer", () => {
    expect(Object.keys(statement).sort()).toEqual([
      "ac",
      "invitation",
      "member",
      "organization",
      "ownership",
      "team",
    ]);
    expect(statement.ownership).toEqual(["transfer"]);
  });

  it("defines exactly owner, admin and member", () => {
    expect(Object.keys(roles).sort()).toEqual(["admin", "member", "owner"]);
  });
});

describe("roleHasPermission", () => {
  it.each<[string, Permissions, boolean]>([
    ["owner", { organization: ["delete"] }, true],
    ["owner", { ownership: ["transfer"] }, true],
    ["owner", { member: ["create", "update", "delete"] }, true],
    ["admin", { member: ["create", "update", "delete"] }, true],
    ["admin", { invitation: ["create", "cancel"] }, true],
    ["admin", { organization: ["update"] }, true],
    ["admin", { organization: ["delete"] }, false],
    ["admin", { ownership: ["transfer"] }, false],
    ["member", { member: ["delete"] }, false],
    ["member", { member: ["update"] }, false],
    ["member", { invitation: ["create"] }, false],
    ["member", { organization: ["update"] }, false],
  ])("%s with %j is %s", (role, permissions, expected) => {
    expect(roleHasPermission(role, permissions)).toBe(expected);
  });

  it("needs every permission asked for", () => {
    expect(
      roleHasPermission("admin", {
        member: ["delete"],
        ownership: ["transfer"],
      }),
    ).toBe(false);
  });

  it("reads several roles and ignores unknown ones", () => {
    expect(roleHasPermission("member,admin", { member: ["delete"] })).toBe(
      true,
    );
    expect(roleHasPermission("viewer", { member: ["delete"] })).toBe(false);
    expect(roleHasPermission("__proto__", { member: ["delete"] })).toBe(false);
    expect(roleHasPermission("", { member: ["delete"] })).toBe(false);
    expect(roleHasPermission(null, { member: ["delete"] })).toBe(false);
    expect(roleHasPermission(undefined, { member: ["delete"] })).toBe(false);
  });

  it("grants nothing for an empty request", () => {
    expect(roleHasPermission("owner", {})).toBe(false);
  });
});

describe("parseRoles and isOwner", () => {
  it("split a stored role list", () => {
    expect(parseRoles("admin, member,,")).toEqual(["admin", "member"]);
    expect(parseRoles(null)).toEqual([]);
    expect(isOwner("member,owner")).toBe(true);
    expect(isOwner("admin")).toBe(false);
    expect(isOwner(undefined)).toBe(false);
  });
});

describe("ASSIGNABLE_ROLES", () => {
  it("never offers the owner role", () => {
    expect(ASSIGNABLE_ROLES).toEqual(["member", "admin"]);
  });
});

describe("memberActions", () => {
  const none = { remove: false, changeRole: false, transferOwnership: false };

  it("lets a member do nothing to anyone", () => {
    for (const targetRole of ["owner", "admin", "member"]) {
      expect(
        memberActions({ viewerRole: "member", targetRole, isSelf: false }),
      ).toEqual(none);
    }
  });

  it("lets an admin manage admins and members but not the owner", () => {
    for (const targetRole of ["admin", "member"]) {
      expect(
        memberActions({ viewerRole: "admin", targetRole, isSelf: false }),
      ).toEqual({ remove: true, changeRole: true, transferOwnership: false });
    }
    expect(
      memberActions({
        viewerRole: "admin",
        targetRole: "owner",
        isSelf: false,
      }),
    ).toEqual(none);
  });

  it("lets an owner manage everyone and hand over ownership", () => {
    expect(
      memberActions({
        viewerRole: "owner",
        targetRole: "member",
        isSelf: false,
      }),
    ).toEqual({ remove: true, changeRole: true, transferOwnership: true });
    expect(
      memberActions({
        viewerRole: "owner",
        targetRole: "owner",
        isSelf: false,
      }),
    ).toEqual({ ...none, remove: true });
  });

  it("offers nothing on the viewer's own row", () => {
    expect(
      memberActions({ viewerRole: "owner", targetRole: "owner", isSelf: true }),
    ).toEqual(none);
  });

  it("offers nothing to a viewer with no role", () => {
    expect(
      memberActions({ viewerRole: null, targetRole: "member", isSelf: false }),
    ).toEqual(none);
  });
});
