import { connection } from "next/server";
import { SocialSignInButtons } from "@/components/auth/social-sign-in-buttons";
import { env } from "@/lib/env";
import { enabledSocialProviders } from "@/lib/social-providers";

/**
 * The social sign-in buttons for the providers configured in `env`, or
 * nothing when none are. Server-only (it reads `env`).
 *
 * `connection()` makes this render at request time, so the buttons follow
 * the running server's environment rather than the one present at build
 * time. Render it inside `<Suspense>` so the rest of the page stays static.
 */
export async function SocialSignIn() {
  await connection();
  const providers = enabledSocialProviders(env);
  if (providers.length === 0) return null;
  return <SocialSignInButtons providers={providers} />;
}
