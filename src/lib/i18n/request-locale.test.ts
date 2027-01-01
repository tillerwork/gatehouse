import { beforeEach, describe, expect, it, vi } from "vitest";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const request = vi.hoisted(() => ({
  cookie: undefined as string | undefined,
  acceptLanguage: null as string | null,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "locale" && request.cookie !== undefined
        ? { name, value: request.cookie }
        : undefined,
  }),
  headers: async () =>
    new Headers(
      request.acceptLanguage === null
        ? {}
        : { "accept-language": request.acceptLanguage },
    ),
}));

async function load() {
  vi.resetModules();
  return import("./request-locale");
}

beforeEach(() => {
  request.cookie = undefined;
  request.acceptLanguage = null;
});

describe("getRequestLocale", () => {
  it("reads the locale cookie first", async () => {
    request.cookie = "es";
    request.acceptLanguage = "en-US";
    const { getRequestLocale } = await load();

    expect(await getRequestLocale()).toBe("es");
  });

  it("then the Accept-Language header", async () => {
    request.cookie = "klingon";
    request.acceptLanguage = "fr;q=0.9, es-MX;q=0.8";
    const { getRequestLocale } = await load();

    expect(await getRequestLocale()).toBe("es");
  });

  it("then English", async () => {
    const { getRequestLocale } = await load();

    expect(await getRequestLocale()).toBe("en");
  });

  it("gives a translator for the request's language", async () => {
    request.acceptLanguage = "es";
    const { getRequestTranslator } = await load();

    const { locale, t } = await getRequestTranslator();
    expect(locale).toBe("es");
    expect(t("common.signIn")).toBe("Iniciar sesión");
  });
});
