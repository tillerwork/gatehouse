import type { Metadata } from "next";
import Link from "next/link";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { getRequestTranslator } from "@/lib/i18n/request-locale";
import { siteConfig } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getRequestTranslator();
  return {
    title: `${t("forgotPassword.pageTitle")} · ${siteConfig.name}`,
  };
}

/** Asks for the account's email and sends a reset link if it exists. */
export default async function ForgotPasswordPage() {
  const { t } = await getRequestTranslator();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("forgotPassword.title")}
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {t("forgotPassword.subtitle")}
        </p>
      </div>
      <ForgotPasswordForm />
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {t("forgotPassword.remembered")}{" "}
        <Link
          href="/sign-in"
          className="font-medium text-zinc-900 underline dark:text-zinc-100"
        >
          {t("common.signIn")}
        </Link>
      </p>
    </div>
  );
}
