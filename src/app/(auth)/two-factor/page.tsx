import type { Metadata } from "next";
import { TwoFactorForm } from "@/components/auth/two-factor-form";
import { getRequestTranslator } from "@/lib/i18n/request-locale";
import { siteConfig } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getRequestTranslator();
  return {
    title: `${t("twoFactor.title")} · ${siteConfig.name}`,
  };
}

/**
 * The second sign-in step. The sign-in form sends users with 2FA on here
 * (with the `callbackURL` they started with) after a correct password.
 * Signed-in users are sent on by `proxy.ts`; opening it without a pending
 * sign-in just gets an "expired" answer from Better Auth.
 */
export default async function TwoFactorPage() {
  const { t } = await getRequestTranslator();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("twoFactor.title")}
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {t("twoFactor.subtitle")}
        </p>
      </div>
      <TwoFactorForm />
    </div>
  );
}
