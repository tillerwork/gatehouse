"use client";

import { useSearchParams } from "next/navigation";
import { FormError } from "@/components/auth/form-field";
import { magicLinkErrorMessage } from "@/lib/magic-link";

/**
 * Shows why a sign-in link did not work when it sent the user back to
 * `/sign-in?via=magic-link&error=...` (used, expired, two-factor on, or
 * banned). Renders an empty alert region otherwise. Uses
 * `useSearchParams`, so render it inside `<Suspense>`.
 */
export function MagicLinkNotice() {
  const searchParams = useSearchParams();
  return <FormError message={magicLinkErrorMessage(searchParams)} />;
}
