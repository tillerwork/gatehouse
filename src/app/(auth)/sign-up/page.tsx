import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { SocialSignIn } from "@/components/auth/social-sign-in";
import { getRequestTranslator } from "@/lib/i18n/request-locale";
import { siteConfig } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getRequestTranslator();
  return {
    title: `${t("signUp.title")} · ${siteConfig.name}`,
  };
}

export default async function SignUpPage() {
  const { t } = await getRequestTranslator();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("signUp.title")}
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {t("signUp.subtitle")}
        </p>
      </div>
      <Suspense fallback={null}>
        <SocialSignIn />
      </Suspense>
      <SignUpForm />
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {t("signUp.haveAccount")}{" "}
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
