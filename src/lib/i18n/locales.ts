/**
 * The languages the auth pages speak and how a request picks one. Pure and
 * free of server-only imports, so the server layout, the language switch and
 * the tests all use it.
 *
 * Order of preference (`negotiateLocale`):
 * 1. The `locale` cookie, when it names a supported language. The language
 *    switch on the auth pages sets it.
 * 2. The browser's `Accept-Language` header, highest quality first, matched
 *    by primary language (`es-MX` counts as `es`).
 * 3. English.
 */

/** Supported languages; the first one is the default. */
export const LOCALES = ["en", "es"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

/** The cookie the language switch sets. Holds a `Locale` and nothing else. */
export const LOCALE_COOKIE_NAME = "locale";

/** How long the language choice is kept, in seconds (one year). */
export const LOCALE_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

/**
 * Each language's name in that language, for the switch. Not translated: a
 * reader looking for their language finds it by its own name.
 */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  es: "Español",
};

export function isLocale(value: unknown): value is Locale {
  return (
    typeof value === "string" && LOCALES.some((locale) => locale === value)
  );
}

/**
 * The supported language a language tag belongs to, matched on the primary
 * subtag and ignoring case (`es`, `ES-419`, `es-MX`), or `null`.
 */
export function localeFromTag(tag: string): Locale | null {
  const primary = tag.trim().toLowerCase().split("-")[0];
  return isLocale(primary) ? primary : null;
}

/**
 * The languages in an `Accept-Language` header, most preferred first:
 * sorted by `q` (1 when missing), ties kept in header order, `q=0` and
 * malformed entries dropped. `*` is kept as a tag; it matches no locale.
 */
export function parseAcceptLanguage(
  header: string | null | undefined,
): string[] {
  if (!header) return [];
  const entries: { tag: string; q: number; index: number }[] = [];
  header.split(",").forEach((part, index) => {
    const [rawTag, ...params] = part.split(";");
    const tag = rawTag?.trim();
    if (!tag || !/^(\*|[a-z]{1,8}(-[a-z0-9]{1,8})*)$/i.test(tag)) return;
    let q = 1;
    for (const param of params) {
      const [key, value] = param.split("=").map((piece) => piece.trim());
      if (key?.toLowerCase() !== "q") continue;
      if (!value || !/^(0(\.\d{0,3})?|1(\.0{0,3})?)$/.test(value)) return;
      q = Number(value);
    }
    if (q > 0) entries.push({ tag, q, index });
  });
  return entries
    .sort((a, b) => b.q - a.q || a.index - b.index)
    .map((entry) => entry.tag);
}

/**
 * The language for a request: the cookie if it names a supported language,
 * otherwise the best supported language in `Accept-Language`, otherwise
 * `DEFAULT_LOCALE`.
 */
export function negotiateLocale({
  cookie,
  acceptLanguage,
}: {
  cookie?: string | null;
  acceptLanguage?: string | null;
}): Locale {
  if (isLocale(cookie)) return cookie;
  for (const tag of parseAcceptLanguage(acceptLanguage)) {
    const locale = localeFromTag(tag);
    if (locale) return locale;
  }
  return DEFAULT_LOCALE;
}

/**
 * The `Set-Cookie`-style string the language switch writes with
 * `document.cookie`. `SameSite=Lax` and path `/` like the app's other
 * cookies, `Secure` over HTTPS. Not `HttpOnly`: the browser sets it, and it
 * holds only a language code.
 */
export function localeCookie(locale: Locale, secure: boolean): string {
  return [
    `${LOCALE_COOKIE_NAME}=${locale}`,
    "Path=/",
    `Max-Age=${LOCALE_COOKIE_MAX_AGE_SECONDS}`,
    "SameSite=Lax",
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}
