import { describe, expect, it, vi } from "vitest";
import { errorMessageFor, translatedCodes } from "@/lib/auth-validation";
import { createTranslator } from "@/lib/i18n/translator";

const GENERIC = "Something went wrong. Please try again.";
const TOO_MANY = "Too many attempts. Wait a moment and try again.";

const table = {
  codes: { KNOWN: "The known code's message." },
  sessionEnded: "Your session has ended. Sign in again to do this.",
  serverMessageCodes: ["INVALID_THING"],
};

describe("errorMessageFor", () => {
  it("gives the common answer to 429, before any code", () => {
    expect(errorMessageFor({ status: 429 }, table)).toBe(TOO_MANY);
    expect(errorMessageFor({ status: 429, code: "KNOWN" }, table)).toBe(
      TOO_MANY,
    );
  });

  it("lets a flow word its own 429 answer", () => {
    expect(
      errorMessageFor({ status: 429 }, { tooManyRequests: "Slow down." }),
    ).toBe("Slow down.");
  });

  it("answers 401 with the flow's session message when it has one", () => {
    expect(errorMessageFor({ status: 401, code: "KNOWN" }, table)).toBe(
      table.sessionEnded,
    );
    expect(errorMessageFor({ status: 401 }, { codes: table.codes })).toBe(
      GENERIC,
    );
  });

  it("looks the code up in the flow's table", () => {
    expect(errorMessageFor({ status: 400, code: "KNOWN" }, table)).toBe(
      "The known code's message.",
    );
  });

  it("never reads inherited properties as codes", () => {
    for (const code of ["toString", "constructor", "__proto__"]) {
      expect(errorMessageFor({ code }, table), code).toBe(GENERIC);
    }
  });

  it("shows the server's message, trimmed, only for codes it trusts", () => {
    expect(
      errorMessageFor(
        { code: "INVALID_THING", message: "  Too long.  " },
        table,
      ),
    ).toBe("Too long.");
    expect(
      errorMessageFor({ code: "INVALID_THING", message: " " }, table),
    ).toBe(GENERIC);
    expect(
      errorMessageFor({ code: "OTHER", message: "Raw server text" }, table),
    ).toBe(GENERIC);
  });

  it("falls back to the generic message, or the flow's fallback", () => {
    expect(errorMessageFor(null, table)).toBe(GENERIC);
    expect(errorMessageFor(undefined, {})).toBe(GENERIC);
    const fallback = vi.fn(() => "From the fallback.");
    const error = { status: 500, code: "UNKNOWN" };
    expect(errorMessageFor(error, { ...table, fallback })).toBe(
      "From the fallback.",
    );
    expect(fallback).toHaveBeenCalledWith(error);
  });

  it("with codesFirst, lets a known code win over 429", () => {
    const locked = {
      codes: { LOCKED: "Locked for a while." },
      codesFirst: true,
    };
    expect(errorMessageFor({ status: 429, code: "LOCKED" }, locked)).toBe(
      "Locked for a while.",
    );
    expect(errorMessageFor({ status: 429, code: "OTHER" }, locked)).toBe(
      TOO_MANY,
    );
  });

  it("gives the common answers in the page's language", () => {
    const spanish = createTranslator("es");
    expect(errorMessageFor({ status: 429 }, {}, spanish)).toBe(
      "Demasiados intentos. Espera un momento e inténtalo de nuevo.",
    );
    expect(errorMessageFor(null, {}, spanish)).toBe(
      "Algo salió mal. Inténtalo de nuevo.",
    );
  });
});

describe("translatedCodes", () => {
  it("turns dictionary keys into messages in the page's language", () => {
    const keys = { INVALID_CODE: "twoFactorError.INVALID_CODE" } as const;
    expect(translatedCodes(keys)).toEqual({
      INVALID_CODE: "That code is not right. Check your app and try again.",
    });
    expect(translatedCodes(keys, createTranslator("es"))).toEqual({
      INVALID_CODE:
        "Ese código no es correcto. Revisa tu app e inténtalo de nuevo.",
    });
  });
});
