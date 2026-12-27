"use server";

import { refresh } from "next/cache";
import { ASSIGNABLE_ROLES, type AssignableRole } from "@/lib/permissions";
import {
  changeMemberRole,
  hasPermission,
  type MemberChangeOutcome,
  removeOrganizationMember,
  requireActionSession,
  transferOrganizationOwnership,
} from "@/lib/session";

export type MemberActionResult = { ok: true } | { ok: false; error: string };

const refusals: Record<Exclude<MemberChangeOutcome, "done">, string> = {
  "no-organization": "Switch to the organization first, then try again.",
  "not-found": "That person is no longer a member of this organization.",
  self: "You can't change your own membership here.",
  "not-allowed": "Your role in this organization doesn't allow that.",
  "owner-protected": "Only an owner can change or remove an owner.",
  "last-owner": "An organization must always have an owner.",
  "already-owner": "That person is already an owner.",
};

function refused(outcome: Exclude<MemberChangeOutcome, "done">) {
  return { ok: false as const, error: refusals[outcome] };
}

function isMemberId(value: unknown): value is string {
  // Better Auth reads a value with "@" as an email, so ids never have one.
  return typeof value === "string" && value.length > 0 && !value.includes("@");
}

function done(outcome: MemberChangeOutcome): MemberActionResult {
  if (outcome !== "done") return refused(outcome);
  // Re-render the page so the members list shows the change.
  refresh();
  return { ok: true };
}

/**
 * Removes a member from the active organization. Server actions can be
 * POSTed to directly, so the input is untrusted: the session is checked
 * first (signed out throws `UnauthorizedError`), then the user's role must
 * have `member: ["delete"]` (owners and admins), and the member must belong
 * to the active organization. Only owners remove owners, and never the last
 * one; Better Auth checks all of it again.
 */
export async function removeMember(
  memberId: unknown,
): Promise<MemberActionResult> {
  await requireActionSession();
  if (!isMemberId(memberId)) return refused("not-found");
  if (!(await hasPermission({ member: ["delete"] }))) {
    return refused("not-allowed");
  }
  return done(await removeOrganizationMember(memberId));
}

/**
 * Gives a member of the active organization the `member` or `admin` role.
 * Needs `member: ["update"]` (owners and admins); an owner's role is left
 * to owners, and the owner role is only given by `transferOwnership`.
 */
export async function updateMemberRole(
  memberId: unknown,
  role: unknown,
): Promise<MemberActionResult> {
  await requireActionSession();
  if (!isMemberId(memberId)) return refused("not-found");
  if (!(ASSIGNABLE_ROLES as readonly unknown[]).includes(role)) {
    return { ok: false, error: "Choose a role." };
  }
  if (!(await hasPermission({ member: ["update"] }))) {
    return refused("not-allowed");
  }
  return done(await changeMemberRole(memberId, role as AssignableRole));
}

/**
 * Makes another member the owner of the active organization; the signed-in
 * owner becomes an admin. Needs `ownership: ["transfer"]`, which only
 * owners have.
 */
export async function transferOwnership(
  memberId: unknown,
): Promise<MemberActionResult> {
  await requireActionSession();
  if (!isMemberId(memberId)) return refused("not-found");
  if (!(await hasPermission({ ownership: ["transfer"] }))) {
    return refused("not-allowed");
  }
  return done(await transferOrganizationOwnership(memberId));
}
