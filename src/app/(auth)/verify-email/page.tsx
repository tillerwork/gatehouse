import type { Metadata } from "next";
import { Suspense } from "react";
import { VerifyEmailStatus } from "@/components/auth/verify-email-status";
import { getRequestTranslator } from "@/lib/i18n/request-locale";
import { siteConfig } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getRequestTranslator();
  return {
    title: `${t("verifyEmail.pageTitle")} · ${siteConfig.name}`,
  };
}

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
