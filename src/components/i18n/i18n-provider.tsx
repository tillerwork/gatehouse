"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Locale } from "@/lib/i18n/locales";
import {
  createTranslator,
  defaultTranslator,
  type Translator,
} from "@/lib/i18n/translator";

// English when no provider is above: components render the same as before
// outside the auth pages and in tests that do not set a language.
const I18nContext = createContext<Translator>(defaultTranslator);

/**
 * Gives client components below it the translator for `locale`. The auth
 * layout renders it with the request's language (`getRequestLocale`), so
 * the server HTML and the browser agree on the language.
 */
export function I18nProvider({
  locale,
  children,
}: {
  locale: Locale;
  children: ReactNode;
}) {
  const translator = useMemo(() => createTranslator(locale), [locale]);
  return (
    <I18nContext.Provider value={translator}>{children}</I18nContext.Provider>
  );
}

/** The page's translator: `const { t } = useTranslator()`. */
export function useTranslator(): Translator {
  return useContext(I18nContext);
}
