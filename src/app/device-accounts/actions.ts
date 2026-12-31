"use server";

import {
  DEVICE_ACCOUNT_ERRORS,
  type DeviceAccountActionResult,
} from "@/lib/device-accounts";
import {
  requireActionSession,
  signOutDeviceAccount,
  switchDeviceAccount,
} from "@/lib/session";

/**
 * Makes another account this browser is signed in to the active one. Server
 * actions can be POSTed to directly, so the input is untrusted: it must be a
 * string, the session is checked first (signed out throws
 * `UnauthorizedError`), and only accounts this browser holds can be chosen
 * (see `switchDeviceAccount`). The client reloads the page afterwards.
 */
export async function switchAccount(
  sessionId: unknown,
): Promise<DeviceAccountActionResult> {
  await requireActionSession();
  if (typeof sessionId !== "string" || !sessionId) {
    return { ok: false, error: DEVICE_ACCOUNT_ERRORS["not-found"] };
  }
  const outcome = await switchDeviceAccount(sessionId);
  if (outcome === "not-found") {
    return { ok: false, error: DEVICE_ACCOUNT_ERRORS["not-found"] };
  }
  return { ok: true };
}

/**
 * Signs this browser out of one of its accounts (the current one included;
 * Better Auth then moves to another account of this browser). Same input
 * checks as `switchAccount`.
 */
export async function signOutAccount(
  sessionId: unknown,
): Promise<DeviceAccountActionResult> {
  await requireActionSession();
  if (typeof sessionId !== "string" || !sessionId) {
    return { ok: false, error: DEVICE_ACCOUNT_ERRORS["not-found"] };
  }
  const outcome = await signOutDeviceAccount(sessionId);
  if (outcome === "not-found") {
    return { ok: false, error: DEVICE_ACCOUNT_ERRORS["not-found"] };
  }
  return { ok: true };
}
