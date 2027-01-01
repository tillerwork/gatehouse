import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetPasswordStatus } from "@/components/auth/reset-password-status";
import { getRequestTranslator } from "@/lib/i18n/request-locale";
import { siteConfig } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getRequestTranslator();
  return {
    title: `${t("resetPassword.pageTitle")} · ${siteConfig.name}`,
    // The URL carries the reset token; never send it on in a Referer header.
    referrer: "no-referrer",
  };
}

/**
 * Where every reset link lands after Better Auth has checked it: with
 * `?token=` when the link is good, or `?error=INVALID_TOKEN` when it is not.
 */
export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordStatus />
    </Suspense>
  );
}
