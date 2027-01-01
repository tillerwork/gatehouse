import { Suspense, type ReactNode } from "react";
import { LanguageSwitch } from "@/components/auth/language-switch";
import { I18nProvider } from "@/components/i18n/i18n-provider";
import { getRequestLocale } from "@/lib/i18n/request-locale";

/**
 * Centered single-column shell shared by the auth pages. The site name link
 * comes from the header in the root layout.
 *
 * The pages speak the request's language (`locale` cookie, then
 * `Accept-Language`, then English), which is request data, so everything
 * below renders at request time inside `<Suspense>`.
 */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-6 py-16">
      <Suspense fallback={null}>
        <LocalizedAuthPage>{children}</LocalizedAuthPage>
      </Suspense>
    </main>
  );
}

async function LocalizedAuthPage({ children }: { children: ReactNode }) {
  const locale = await getRequestLocale();
  return (
    <I18nProvider locale={locale}>
      <div lang={locale} className="flex flex-col gap-8">
        {children}
        <LanguageSwitch />
      </div>
    </I18nProvider>
  );
}
