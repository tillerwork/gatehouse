import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/locales";
import { en, type MessageKey, type Messages } from "@/lib/i18n/messages/en";
import { es } from "@/lib/i18n/messages/es";

/**
 * Looks up auth UI text in the dictionary for one language. Pure and free of
 * server-only imports: server pages build one with `createTranslator`,
 * client components get the page's one from `useTranslator()`, and the
 * message helpers in `auth-validation.ts`, `email-otp.ts`, `two-factor.ts`
 * and friends take one as an optional last argument (English by default, so
 * the server and the settings pages keep their English messages).
 *
 * No library: the dictionaries are plain objects and placeholders are
 * `{name}`, replaced by `t(key, { name })`.
 */

export type { MessageKey, Messages } from "@/lib/i18n/messages/en";

export const MESSAGES: Record<Locale, Messages> = { en, es };

export type MessageParams = Record<string, string | number>;

export type Translator = {
  locale: Locale;
  /** The text for `key` with `{placeholders}` filled from `params`. */
  t: (key: MessageKey, params?: MessageParams) => string;
  /** True when `key` is a known message key (for keys built from codes). */
  has: (key: string) => key is MessageKey;
};

/**
 * Fills `{name}` placeholders. A placeholder with no value is left as it is,
 * so a missing parameter shows up in tests instead of vanishing.
 */
export function interpolate(template: string, params?: MessageParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  );
}

/** The `{placeholders}` a message uses, sorted (for the dictionary test). */
export function placeholdersOf(template: string): string[] {
  return [...template.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
}

export function createTranslator(locale: Locale): Translator {
  const messages = MESSAGES[locale];
  return {
    locale,
    t: (key, params) => interpolate(messages[key] ?? en[key], params),
    has: (key: string): key is MessageKey => Object.hasOwn(en, key),
  };
}

/** The default (English) translator the message helpers fall back to. */
export const defaultTranslator: Translator = createTranslator(DEFAULT_LOCALE);
