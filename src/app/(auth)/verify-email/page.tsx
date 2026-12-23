import type { Metadata } from "next";
import { Suspense } from "react";
import { VerifyEmailStatus } from "@/components/auth/verify-email-status";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: `Verify your email · ${siteConfig.name}`,
};

/**
 * Where sign-up sends new users, and where every verification link lands
 * after Better Auth has checked it: `?status=verified` on success, or with
 * `error=TOKEN_EXPIRED` / `error=INVALID_TOKEN` when the link is bad.
 */
export default function VerifyEmailPage() {
  return (
    <Suspense fallback={null}>
      <VerifyEmailStatus />
    </Suspense>
  );
}
