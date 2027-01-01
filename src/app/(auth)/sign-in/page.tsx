import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AddAccountNotice } from "@/components/auth/add-account-notice";
import { EmailOtpForm } from "@/components/auth/email-otp-form";
import { MagicLinkForm } from "@/components/auth/magic-link-form";
import { MagicLinkNotice } from "@/components/auth/magic-link-notice";
import { PasskeySignIn } from "@/components/auth/passkey-sign-in";
import { SignInForm } from "@/components/auth/sign-in-form";
import { SocialSignIn } from "@/components/auth/social-sign-in";
import { getRequestTranslator } from "@/lib/i18n/request-locale";
import { siteConfig } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getRequestTranslator();
  return {
    title: `${t("signIn.title")} · ${siteConfig.name}`,
  };
}

export default async function SignInPage() {
  const { t } = await getRequestTranslator();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("signIn.title")}
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {t("signIn.subtitle")}
        </p>
      </div>
      <Suspense fallback={null}>
        <AddAccountNotice />
      </Suspense>
      <Suspense fallback={null}>
        <MagicLinkNotice />
      </Suspense>
      <Suspense fallback={null}>
        <SocialSignIn />
      </Suspense>
      <PasskeySignIn />
      <SignInForm />
      <div
        role="separator"
        className="flex items-center gap-3 text-sm text-zinc-600 dark:text-zinc-400"
      >
        <span className="h-px flex-1 bg-zinc-300 dark:bg-zinc-700" />
        {t("common.or")}
        <span className="h-px flex-1 bg-zinc-300 dark:bg-zinc-700" />
      </div>
      <MagicLinkForm />
      <EmailOtpForm />
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {t("signIn.noAccount")}{" "}
        <Link
          href="/sign-up"
          className="font-medium text-zinc-900 underline dark:text-zinc-100"
        >
          {t("signIn.createAccount")}
        </Link>
      </p>
    </div>
  );
}
