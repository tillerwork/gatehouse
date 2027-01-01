import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOCALE,
  LOCALES,
  LOCALE_COOKIE_MAX_AGE_SECONDS,
  LOCALE_COOKIE_NAME,
  LOCALE_NAMES,
  isLocale,
  localeCookie,
  localeFromTag,
  negotiateLocale,
  parseAcceptLanguage,
} from "./locales";

describe("locales", () => {
  it("speaks English and Spanish, English by default", () => {
    expect(LOCALES).toEqual(["en", "es"]);
    expect(DEFAULT_LOCALE).toBe("en");
    expect(LOCALE_NAMES).toEqual({ en: "English", es: "Español" });
  });

  it("knows only the supported codes", () => {
    expect(isLocale("en")).toBe(true);
    expect(isLocale("es")).toBe(true);
    for (const value of ["fr", "EN", "es-MX", "", null, undefined, 1]) {
      expect(isLocale(value), String(value)).toBe(false);
    }
  });

  it("matches a language tag by its primary subtag", () => {
    expect(localeFromTag("es")).toBe("es");
    expect(localeFromTag("es-MX")).toBe("es");
    expect(localeFromTag("ES-419")).toBe("es");
    expect(localeFromTag(" en-GB ")).toBe("en");
    expect(localeFromTag("fr-CA")).toBeNull();
    expect(localeFromTag("*")).toBeNull();
  });
});

describe("parseAcceptLanguage", () => {
  it("sorts by quality and keeps header order for ties", () => {
    expect(
      parseAcceptLanguage("fr;q=0.9, es-MX, en;q=0.8, de;q=0.9, *;q=0.1"),
    ).toEqual(["es-MX", "fr", "de", "en", "*"]);
  });

  it("drops q=0, malformed entries and bad quality values", () => {
    expect(
      parseAcceptLanguage("es;q=0, en;q=abc, fr;q=1.5, <script>, de;q=0.5"),
    ).toEqual(["de"]);
  });

  it("gives nothing for a missing or empty header", () => {
    expect(parseAcceptLanguage(null)).toEqual([]);
    expect(parseAcceptLanguage(undefined)).toEqual([]);
    expect(parseAcceptLanguage("")).toEqual([]);
    expect(parseAcceptLanguage(" , ;q=1")).toEqual([]);
  });
});

describe("negotiateLocale", () => {
  it("uses the cookie first", () => {
    expect(negotiateLocale({ cookie: "es", acceptLanguage: "en-US,en" })).toBe(
      "es",
    );
    expect(negotiateLocale({ cookie: "en", acceptLanguage: "es" })).toBe("en");
  });

  it("ignores a cookie that names no supported language", () => {
    expect(negotiateLocale({ cookie: "fr", acceptLanguage: "es" })).toBe("es");
    expect(negotiateLocale({ cookie: "es-MX" })).toBe("en");
    expect(negotiateLocale({ cookie: "<b>es</b>" })).toBe("en");
  });

  it("otherwise takes the best supported language from Accept-Language", () => {
    expect(negotiateLocale({ acceptLanguage: "es-ES,es;q=0.9,en;q=0.8" })).toBe(
      "es",
    );
    expect(negotiateLocale({ acceptLanguage: "en;q=0.5, es;q=0.6" })).toBe(
      "es",
    );
    expect(
      negotiateLocale({ acceptLanguage: "fr-FR, fr;q=0.9, es;q=0.2" }),
    ).toBe("es");
    expect(negotiateLocale({ acceptLanguage: "es;q=0, en;q=0.1" })).toBe("en");
  });

  it("falls back to English for unknown languages or no header", () => {
    expect(
      negotiateLocale({ acceptLanguage: "fr-FR, de;q=0.8, *;q=0.5" }),
    ).toBe("en");
    expect(negotiateLocale({ acceptLanguage: "garbage;;;" })).toBe("en");
    expect(negotiateLocale({})).toBe("en");
  });
});

describe("localeCookie", () => {
  it("sets the locale for the whole site for a year, SameSite=Lax", () => {
    expect(localeCookie("es", false)).toBe(
      `${LOCALE_COOKIE_NAME}=es; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax`,
    );
    expect(LOCALE_COOKIE_NAME).toBe("locale");
    expect(LOCALE_COOKIE_MAX_AGE_SECONDS).toBe(31_536_000);
  });

  it("is Secure over HTTPS", () => {
    expect(localeCookie("en", true)).toMatch(/; Secure$/);
  });
});
