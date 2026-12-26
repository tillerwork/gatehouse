"use server";

import { refresh } from "next/cache";
import {
  requireActionSession,
  revokeOtherSessions as revokeOtherSessionsForUser,
  revokeSessionById,
} from "@/lib/session";

export type RevokeActionResult = { ok: true } | { ok: false; error: string };

const refusals = {
  current: "That is the session you are using now. Sign out to end it instead.",
  "not-found": "That session has already ended or isn't yours.",
  "not-fresh":
    "For your security, sign out and sign in again before ending sessions.",
} as const;

/**
 * Ends one of the signed-in user's other sessions. Server actions can be
 * POSTed to directly, so the input is untrusted: it must be a string, the
 * session is checked first (signed out throws `UnauthorizedError`), and only
 * the user's own sessions can be ended (see `revokeSessionById`).
 */
export async function revokeSession(
  sessionId: unknown,
): Promise<RevokeActionResult> {
  await requireActionSession();

  if (typeof sessionId !== "string" || !sessionId) {
    return { ok: false, error: refusals["not-found"] };
  }

  const outcome = await revokeSessionById(sessionId);
  if (outcome !== "revoked") return { ok: false, error: refusals[outcome] };

  // Re-render the page so the list no longer shows the session.
  refresh();
  return { ok: true };
}

/**
 * Ends every session of the signed-in user except the one making this
 * request, so every other device is signed out.
 */
export async function revokeOtherSessions(): Promise<RevokeActionResult> {
  await requireActionSession();
  await revokeOtherSessionsForUser();
  refresh();
  return { ok: true };
}
