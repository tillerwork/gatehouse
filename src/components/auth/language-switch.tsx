"use client";

import { useRouter } from "next/navigation";
import { useTranslator } from "@/components/i18n/i18n-provider";
import {
  LOCALES,
  LOCALE_NAMES,
  localeCookie,
  type Locale,
} from "@/lib/i18n/locales";

const buttonClass =
  "rounded-sm underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none aria-pressed:font-medium aria-pressed:text-zinc-900 aria-pressed:no-underline dark:aria-pressed:text-zinc-100";

/** Stores the choice in the `locale` cookie (`Secure` over HTTPS). */
function saveLocale(locale: Locale) {
  document.cookie = localeCookie(locale, window.location.protocol === "https:");
}

/**
 * The language switch under the auth pages. Each language is named in its
 * own language (with `lang`, so screen readers pronounce it right). Picking
 * one stores it in the `locale` cookie and re-renders the page on the
 * server, which then reads the cookie (see `getRequestLocale`).
 */
export function LanguageSwitch() {
  const router = useRouter();
  const { locale: current, t } = useTranslator();

  function choose(locale: Locale) {
    if (locale === current) return;
    saveLocale(locale);
    router.refresh();
  }

  return (
    <nav
      aria-label={t("language.label")}
      className="flex justify-center gap-4 text-sm text-zinc-600 dark:text-zinc-400"
    >
      {LOCALES.map((locale) => (
        <button
          key={locale}
          type="button"
          lang={locale}
          aria-pressed={locale === current}
          onClick={() => choose(locale)}
          className={buttonClass}
        >
          {LOCALE_NAMES[locale]}
        </button>
      ))}
    </nav>
  );
}
