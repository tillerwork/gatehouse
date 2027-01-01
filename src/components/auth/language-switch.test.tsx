// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/i18n-provider";
import { LOCALE_COOKIE_NAME, type Locale } from "@/lib/i18n/locales";
import { LanguageSwitch } from "./language-switch";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

function clearCookie() {
  document.cookie = `${LOCALE_COOKIE_NAME}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
}

afterEach(() => {
  cleanup();
  clearCookie();
  vi.clearAllMocks();
});

function setup(locale: Locale) {
  const user = userEvent.setup();
  render(
    <I18nProvider locale={locale}>
      <LanguageSwitch />
    </I18nProvider>,
  );
  return { user };
}

describe("LanguageSwitch", () => {
  it("names each language in its own language and marks the current one", () => {
    setup("en");

    const nav = screen.getByRole("navigation", { name: "Language" });
    const english = screen.getByRole("button", { name: "English" });
    const spanish = screen.getByRole("button", { name: "Español" });
    expect(nav.contains(english)).toBe(true);
    expect(english.getAttribute("lang")).toBe("en");
    expect(spanish.getAttribute("lang")).toBe("es");
    expect(english.getAttribute("aria-pressed")).toBe("true");
    expect(spanish.getAttribute("aria-pressed")).toBe("false");
  });

  it("labels itself in the page's language", () => {
    setup("es");

    expect(screen.getByRole("navigation", { name: "Idioma" })).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "Español" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("stores the choice in the locale cookie and re-renders the page", async () => {
    const { user } = setup("en");

    await user.click(screen.getByRole("button", { name: "Español" }));

    expect(document.cookie).toContain(`${LOCALE_COOKIE_NAME}=es`);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the current language is picked again", async () => {
    const { user } = setup("es");

    await user.click(screen.getByRole("button", { name: "Español" }));

    expect(document.cookie).not.toContain(LOCALE_COOKIE_NAME);
    expect(refresh).not.toHaveBeenCalled();
  });
});
