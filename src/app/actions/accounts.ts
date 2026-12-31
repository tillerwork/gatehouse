"use server";

import {
  ACCOUNT_NOT_AVAILABLE_MESSAGE,
  type DeviceAccount,
} from "@/lib/multi-session";
import {
  listDeviceAccounts,
  requireActionSession,
  signOutDeviceAccount,
  switchDeviceAccount,
} from "@/lib/session";

/**
 * Server actions behind the account list in the user menu (see
 * `multi-session.ts`). They take and return session ids, never tokens.
 * Server actions can be POSTed to directly, so every input is untrusted:
 * the session is checked first (signed out throws `UnauthorizedError`) and
 * an id is only looked up among this browser's own device sessions.
 */

export type AccountActionResult = { ok: true } | { ok: false; error: string };

/** The accounts signed in in this browser, the current one first. */
export async function listSignedInAccounts(): Promise<DeviceAccount[]> {
  await requireActionSession();
  return listDeviceAccounts();
}

/** Switches to another account signed in in this browser. */
export async function switchAccount(
  sessionId: unknown,
): Promise<AccountActionResult> {
  await requireActionSession();
  if (typeof sessionId !== "string" || !sessionId) {
    return { ok: false, error: ACCOUNT_NOT_AVAILABLE_MESSAGE };
  }
  const outcome = await switchDeviceAccount(sessionId);
  return outcome === "done"
    ? { ok: true }
    : { ok: false, error: ACCOUNT_NOT_AVAILABLE_MESSAGE };
}

/**
 * Signs out of one account signed in in this browser. Signing out of the
 * current one switches to another, or signs out when it was the last.
 */
export async function signOutAccount(
  sessionId: unknown,
): Promise<AccountActionResult> {
  await requireActionSession();
  if (typeof sessionId !== "string" || !sessionId) {
    return { ok: false, error: ACCOUNT_NOT_AVAILABLE_MESSAGE };
  }
  const outcome = await signOutDeviceAccount(sessionId);
  return outcome === "done"
    ? { ok: true }
    : { ok: false, error: ACCOUNT_NOT_AVAILABLE_MESSAGE };
}
