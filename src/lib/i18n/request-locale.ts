import "server-only";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import {
  LOCALE_COOKIE_NAME,
  negotiateLocale,
  type Locale,
} from "@/lib/i18n/locales";
import { createTranslator, type Translator } from "@/lib/i18n/translator";

/**
 * The language of the current request: the `locale` cookie, otherwise
 * `Accept-Language`, otherwise English (see `negotiateLocale`). Reads
 * request data, so it renders at request time: call it inside `<Suspense>`
 * (the auth layout wraps its pages in one). Cached per request.
 */
export const getRequestLocale = cache(async (): Promise<Locale> => {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
  return negotiateLocale({
    cookie: cookieStore.get(LOCALE_COOKIE_NAME)?.value,
    acceptLanguage: headerList.get("accept-language"),
  });
});

/** A translator for the current request's language. */
export async function getRequestTranslator(): Promise<Translator> {
  return createTranslator(await getRequestLocale());
}
