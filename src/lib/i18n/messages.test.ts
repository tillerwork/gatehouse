import { describe, expect, it } from "vitest";
import { LOCALES } from "./locales";
import { en } from "./messages/en";
import { es } from "./messages/es";
import {
  MESSAGES,
  createTranslator,
  defaultTranslator,
  interpolate,
  placeholdersOf,
} from "./translator";

const englishKeys = Object.keys(en).sort();

describe("dictionaries", () => {
  it("has one for every supported language", () => {
    expect(Object.keys(MESSAGES).sort()).toEqual([...LOCALES].sort());
    expect(MESSAGES.en).toBe(en);
    expect(MESSAGES.es).toBe(es);
  });

  it.each(LOCALES.filter((locale) => locale !== "en"))(
    "%s has an entry for every English key and no others",
    (locale) => {
      const messages: Record<string, string> = MESSAGES[locale];
      const missing = englishKeys.filter(
        (key) => !Object.hasOwn(messages, key),
      );
      const extra = Object.keys(messages).filter(
        (key) => !Object.hasOwn(en, key),
      );
      expect(missing, `missing in ${locale}`).toEqual([]);
      expect(extra, `unknown keys in ${locale}`).toEqual([]);
    },
  );

  it.each(LOCALES)("%s has no empty messages", (locale) => {
    const empty = Object.entries(MESSAGES[locale])
      .filter(([, text]) => !text.trim())
      .map(([key]) => key);
    expect(empty).toEqual([]);
  });

  it.each(LOCALES.filter((locale) => locale !== "en"))(
    "%s keeps the placeholders of every English message",
    (locale) => {
      for (const key of englishKeys) {
        const english = en[key as keyof typeof en];
        const translated = MESSAGES[locale][key as keyof typeof en];
        expect(placeholdersOf(translated), `${locale} ${key}`).toEqual(
          placeholdersOf(english),
        );
      }
    },
  );

  it("is actually translated, not copied from English", () => {
    const same = englishKeys.filter(
      (key) => en[key as keyof typeof en] === es[key as keyof typeof en],
    );
    expect(same).toEqual([]);
  });
});

describe("interpolate", () => {
  it("fills placeholders and leaves unknown ones visible", () => {
    expect(interpolate("Use at least {min} characters.", { min: 12 })).toBe(
      "Use at least 12 characters.",
    );
    expect(interpolate("{a} and {b}", { a: "x" })).toBe("x and {b}");
    expect(interpolate("No params {x}")).toBe("No params {x}");
  });

  it("does not read inherited properties as values", () => {
    expect(interpolate("{toString}", {})).toBe("{toString}");
  });
});

describe("createTranslator", () => {
  it("looks up and fills messages in its language", () => {
    const { locale, t } = createTranslator("es");
    expect(locale).toBe("es");
    expect(t("signIn.title")).toBe("Iniciar sesión");
    expect(t("social.continueWith", { provider: "GitHub" })).toBe(
      "Continuar con GitHub",
    );
  });

  it("defaults to English", () => {
    expect(defaultTranslator.locale).toBe("en");
    expect(defaultTranslator.t("common.passwordHint", { min: 12 })).toBe(
      "At least 12 characters.",
    );
  });

  it("knows which keys exist", () => {
    const { has } = createTranslator("es");
    expect(has("serverError.INVALID_EMAIL")).toBe(true);
    expect(has("serverError.SOMETHING_NEW")).toBe(false);
    expect(has("toString")).toBe(false);
  });
});
