"use server";

import { refresh } from "next/cache";
import { env } from "@/lib/env";
import { requireActionSession, unlinkProvider } from "@/lib/session";
import { LAST_SIGN_IN_METHOD_MESSAGE } from "@/lib/sign-in-methods";
import { enabledSocialProviders } from "@/lib/social-providers";

export type UnlinkActionResult = { ok: true } | { ok: false; error: string };

const refusals = {
  "last-method": LAST_SIGN_IN_METHOD_MESSAGE,
  "not-linked": "That sign-in method isn't linked to your account.",
  "not-fresh":
    "For your security, sign out and sign in again before removing a sign-in method.",
} as const;

/**
 * Removes a linked social account (GitHub or Google) from the signed-in
 * user. Server actions can be POSTed to directly, so the input is treated as
 * untrusted: it must name a provider that is switched on, the session is
 * checked first (signed out throws `UnauthorizedError`), and the last
 * sign-in method is never removed.
 */
export async function unlinkSignInMethod(
  providerId: unknown,
): Promise<UnlinkActionResult> {
  await requireActionSession();

  const providers: readonly string[] = enabledSocialProviders(env);
  if (typeof providerId !== "string" || !providers.includes(providerId)) {
    return { ok: false, error: "That sign-in method can't be removed here." };
  }

  const outcome = await unlinkProvider(providerId);
  if (outcome !== "unlinked") return { ok: false, error: refusals[outcome] };

  // Re-render the page so the list shows the account as no longer linked.
  refresh();
  return { ok: true };
}
