import { describe, expect, it } from "vitest";
import {
  DEFAULT_AUTH_REDIRECT,
  NAME_MAX_LENGTH,
  authErrorMessage,
  callbackURLFromSearch,
  flowErrorMessage,
  hasErrors,
  isEmailNotVerified,
  safeCallbackURL,
  translatedCodes,
  validateEmail,
  validateNewPassword,
  validateResetPassword,
  validateSignIn,
  validateSignUp,
} from "./auth-validation";
import { createTranslator, defaultTranslator } from "./i18n/translator";
import { passwordPolicy } from "./password-policy";

const GOOD_PASSWORD = "correct horse battery staple";

describe("validateEmail", () => {
  it("accepts ordinary addresses, ignoring surrounding spaces", () => {
    expect(validateEmail("person@example.com")).toBeUndefined();
    expect(validateEmail("first.last+tag@sub.example.co.uk")).toBeUndefined();
    expect(validateEmail("  person@example.com  ")).toBeUndefined();
  });

  it("asks for an address when empty or blank", () => {
    expect(validateEmail("")).toBe("Enter your email address.");
    expect(validateEmail("   ")).toBe("Enter your email address.");
  });

  it.each([
    "person",
    "person@",
    "@example.com",
    "person@example",
    "per son@example.com",
    "person@@example.com",
  ])("rejects %j", (email) => {
    expect(validateEmail(email)).toMatch(/valid email address/);
  });
});

describe("validateNewPassword", () => {
  it("accepts passwords inside the policy's length range", () => {
    expect(
      validateNewPassword("a".repeat(passwordPolicy.minLength)),
    ).toBeUndefined();
    expect(
      validateNewPassword("a".repeat(passwordPolicy.maxLength)),
    ).toBeUndefined();
  });

  it("rejects empty, too short and too long passwords", () => {
    expect(validateNewPassword("")).toBe("Enter a password.");
    expect(validateNewPassword("a".repeat(passwordPolicy.minLength - 1))).toBe(
      `Use at least ${passwordPolicy.minLength} characters.`,
    );
    expect(validateNewPassword("a".repeat(passwordPolicy.maxLength + 1))).toBe(
      `Use at most ${passwordPolicy.maxLength} characters.`,
    );
  });

  it("does not trim: spaces count towards the length", () => {
    expect(
      validateNewPassword(" ".repeat(passwordPolicy.minLength)),
    ).toBeUndefined();
  });
});

describe("validateSignIn", () => {
  it("passes an email or a username with a password", () => {
    expect(
      validateSignIn({ identifier: "person@example.com", password: "x" }),
    ).toEqual({});
    expect(validateSignIn({ identifier: "ada_l", password: "x" })).toEqual({});
  });

  it("reports each missing or bad field", () => {
    expect(validateSignIn({ identifier: "", password: "" })).toEqual({
      identifier: "Enter your email or username.",
      password: "Enter your password.",
    });
    expect(validateSignIn({ identifier: "   ", password: "x" })).toEqual({
      identifier: "Enter your email or username.",
    });
    expect(validateSignIn({ identifier: "nope@", password: "x" })).toEqual({
      identifier: expect.stringMatching(/valid email address/),
    });
  });

  it("leaves username rules to the server, so a bad one reads like a wrong one", () => {
    expect(validateSignIn({ identifier: "a", password: "x" })).toEqual({});
    expect(validateSignIn({ identifier: "admin", password: "x" })).toEqual({});
  });

  it("does not apply new-password length rules to existing passwords", () => {
    expect(
      validateSignIn({ identifier: "person@example.com", password: "short" }),
    ).toEqual({});
  });
});

describe("validateSignUp", () => {
  const valid = {
    name: "Ada Lovelace",
    email: "ada@example.com",
    password: GOOD_PASSWORD,
    confirmPassword: GOOD_PASSWORD,
  };

  it("passes valid input", () => {
    expect(validateSignUp(valid)).toEqual({});
  });

  it("requires every field", () => {
    expect(
      validateSignUp({
        name: " ",
        email: "",
        password: "",
        confirmPassword: "",
      }),
    ).toEqual({
      name: "Enter your name.",
      email: "Enter your email address.",
      password: "Enter a password.",
      confirmPassword: "Enter your password again.",
    });
  });

  it("limits the name length", () => {
    expect(
      validateSignUp({ ...valid, name: "a".repeat(NAME_MAX_LENGTH + 1) }).name,
    ).toBe(`Use at most ${NAME_MAX_LENGTH} characters.`);
  });

  it("enforces the password policy", () => {
    expect(
      validateSignUp({ ...valid, password: "short", confirmPassword: "short" })
        .password,
    ).toBe(`Use at least ${passwordPolicy.minLength} characters.`);
  });

  it("requires the confirmation to match exactly", () => {
    expect(
      validateSignUp({ ...valid, confirmPassword: `${GOOD_PASSWORD} ` }),
    ).toEqual({ confirmPassword: "Passwords do not match." });
  });
});

describe("hasErrors", () => {
  it("is true only when some field has a message", () => {
    expect(hasErrors({})).toBe(false);
    expect(hasErrors({ email: undefined })).toBe(false);
    expect(hasErrors({ email: "Enter your email address." })).toBe(true);
  });
});

describe("safeCallbackURL", () => {
  it("defaults to the dashboard", () => {
    expect(DEFAULT_AUTH_REDIRECT).toBe("/dashboard");
    expect(safeCallbackURL(null)).toBe("/dashboard");
    expect(safeCallbackURL(undefined)).toBe("/dashboard");
    expect(safeCallbackURL("")).toBe("/dashboard");
  });

  it("keeps same-origin relative paths with query and hash", () => {
    expect(safeCallbackURL("/settings")).toBe("/settings");
    expect(safeCallbackURL("/settings?tab=security#2fa")).toBe(
      "/settings?tab=security#2fa",
    );
    expect(safeCallbackURL("/")).toBe("/");
  });

  it("normalizes dot segments without leaving the origin", () => {
    expect(safeCallbackURL("/a/../settings")).toBe("/settings");
  });

  it.each([
    "https://evil.example/phish",
    "http://evil.example",
    "//evil.example/path",
    "///evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "/%0a/evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "settings",
    " /settings",
    "mailto:person@example.com",
  ])("rejects %j", (raw) => {
    const result = safeCallbackURL(raw);
    // Either the fallback, or (for encoded input) a path that stays on-site.
    expect(result.startsWith("/")).toBe(true);
    expect(result.startsWith("//")).toBe(false);
    expect(new URL(result, "https://app.example").origin).toBe(
      "https://app.example",
    );
    if (!raw.startsWith("/%")) expect(result).toBe("/dashboard");
  });

  it("uses a custom fallback", () => {
    expect(safeCallbackURL("https://evil.example", "/")).toBe("/");
  });
});

describe("callbackURLFromSearch", () => {
  it("reads and sanitizes callbackURL from a query string", () => {
    expect(callbackURLFromSearch("")).toBe("/dashboard");
    expect(callbackURLFromSearch("?callbackURL=%2Fsettings")).toBe("/settings");
    expect(
      callbackURLFromSearch("?callbackURL=https%3A%2F%2Fevil.example"),
    ).toBe("/dashboard");
    expect(callbackURLFromSearch("?callbackURL=%2F%2Fevil.example")).toBe(
      "/dashboard",
    );
  });
});

describe("authErrorMessage", () => {
  it("shows the server's message", () => {
    expect(
      authErrorMessage({ message: "Invalid email or password", status: 401 }),
    ).toBe("Invalid email or password");
  });

  it("explains rate limiting", () => {
    expect(
      authErrorMessage({ message: "Too many requests", status: 429 }),
    ).toBe("Too many attempts. Wait a moment and try again.");
  });

  it("explains an unverified email instead of Better Auth's terse message", () => {
    expect(
      authErrorMessage({
        message: "Email not verified",
        status: 403,
        code: "EMAIL_NOT_VERIFIED",
      }),
    ).toBe(
      "Verify your email address before signing in. Check your inbox for the link.",
    );
  });

  it("falls back to a generic message", () => {
    expect(authErrorMessage(null)).toBe(
      "Something went wrong. Please try again.",
    );
    expect(authErrorMessage({ message: "  ", status: 500 })).toBe(
      "Something went wrong. Please try again.",
    );
  });
});

describe("isEmailNotVerified", () => {
  it("matches only Better Auth's EMAIL_NOT_VERIFIED code", () => {
    expect(
      isEmailNotVerified({ code: "EMAIL_NOT_VERIFIED", status: 403 }),
    ).toBe(true);
    expect(isEmailNotVerified({ status: 403, message: "Forbidden" })).toBe(
      false,
    );
    expect(isEmailNotVerified({ code: "INVALID_EMAIL_OR_PASSWORD" })).toBe(
      false,
    );
    expect(isEmailNotVerified(null)).toBe(false);
  });
});

describe("validateResetPassword", () => {
  const good = "a long enough password";

  it("accepts a valid password typed twice", () => {
    expect(
      validateResetPassword({ password: good, confirmPassword: good }),
    ).toEqual({});
  });

  it("applies the new-password length rules", () => {
    expect(
      validateResetPassword({ password: "short", confirmPassword: "short" })
        .password,
    ).toBe(`Use at least ${passwordPolicy.minLength} characters.`);
    expect(
      validateResetPassword({ password: "", confirmPassword: "" }),
    ).toEqual({
      password: "Enter a password.",
      confirmPassword: "Enter your new password again.",
    });
  });

  it("requires the confirmation to match", () => {
    expect(
      validateResetPassword({ password: good, confirmPassword: `${good}!` }),
    ).toEqual({ confirmPassword: "Passwords do not match." });
  });
});

describe("flowErrorMessage", () => {
  const TOO_MANY = "Too many attempts. Wait a moment and try again.";
  const GENERIC = "Something went wrong. Please try again.";
  const flow = {
    signedOut: "Your session has ended. Sign in again to save it.",
    codes: { TAKEN: "That one is taken." },
    serverMessageCodes: ["INVALID_THING"],
  };

  it("gives the common answers to a flow with no entries", () => {
    expect(flowErrorMessage({ status: 429 }, {})).toBe(TOO_MANY);
    expect(flowErrorMessage({ status: 500, message: "db down" }, {})).toBe(
      GENERIC,
    );
    expect(flowErrorMessage(null, {})).toBe(GENERIC);
    expect(flowErrorMessage(undefined, {})).toBe(GENERIC);
  });

  it("answers a 401 with the flow's sign-in message only when it has one", () => {
    expect(flowErrorMessage({ status: 401 }, flow)).toBe(flow.signedOut);
    expect(flowErrorMessage({ status: 401, message: "Unauthorized" }, {})).toBe(
      GENERIC,
    );
  });

  it("maps the flow's codes to its messages", () => {
    expect(flowErrorMessage({ status: 400, code: "TAKEN" }, flow)).toBe(
      "That one is taken.",
    );
    expect(flowErrorMessage({ status: 400, code: "OTHER" }, flow)).toBe(
      GENERIC,
    );
  });

  it("never looks a code up on Object.prototype", () => {
    for (const code of ["toString", "constructor", "__proto__"]) {
      expect(flowErrorMessage({ code }, flow)).toBe(GENERIC);
    }
  });

  it("shows the server's message, trimmed, for pass-through codes only", () => {
    expect(
      flowErrorMessage(
        { status: 400, code: "INVALID_THING", message: "  Too short.  " },
        flow,
      ),
    ).toBe("Too short.");
    expect(
      flowErrorMessage(
        { status: 400, code: "INVALID_THING", message: " " },
        flow,
      ),
    ).toBe(GENERIC);
    expect(
      flowErrorMessage({ status: 400, code: "OTHER", message: "Raw" }, flow),
    ).toBe(GENERIC);
  });

  it("puts 429 and 401 before the codes unless codesFirst is set", () => {
    expect(flowErrorMessage({ status: 429, code: "TAKEN" }, flow)).toBe(
      TOO_MANY,
    );
    expect(flowErrorMessage({ status: 401, code: "TAKEN" }, flow)).toBe(
      flow.signedOut,
    );
    const first = { ...flow, codesFirst: true };
    expect(flowErrorMessage({ status: 429, code: "TAKEN" }, first)).toBe(
      "That one is taken.",
    );
    expect(flowErrorMessage({ status: 401, code: "TAKEN" }, first)).toBe(
      "That one is taken.",
    );
    expect(flowErrorMessage({ status: 429 }, first)).toBe(TOO_MANY);
  });

  it("uses the flow's own 429 message and fallback when given", () => {
    const custom = {
      tooManyRequests: "Too many requests. Wait a few minutes.",
      fallback: (error: { message?: string | null } | null | undefined) =>
        `fallback: ${error?.message ?? "none"}`,
    };
    expect(flowErrorMessage({ status: 429 }, custom)).toBe(
      "Too many requests. Wait a few minutes.",
    );
    expect(flowErrorMessage({ status: 500, message: "boom" }, custom)).toBe(
      "fallback: boom",
    );
    expect(flowErrorMessage(null, custom)).toBe("fallback: none");
  });

  it("takes the common answers from the translator", () => {
    const spanish = createTranslator("es");
    expect(flowErrorMessage({ status: 429 }, {}, spanish)).toBe(
      spanish.t("error.tooManyAttempts"),
    );
    expect(flowErrorMessage({ status: 500 }, {}, spanish)).toBe(
      spanish.t("error.generic"),
    );
    expect(spanish.t("error.generic")).not.toBe(GENERIC);
  });
});

describe("translatedCodes", () => {
  it("translates each code's dictionary key", () => {
    const keys = { A: "error.generic", B: "error.tooManyAttempts" } as const;
    expect(translatedCodes(keys, defaultTranslator)).toEqual({
      A: "Something went wrong. Please try again.",
      B: "Too many attempts. Wait a moment and try again.",
    });
    const spanish = createTranslator("es");
    expect(translatedCodes(keys, spanish)).toEqual({
      A: spanish.t("error.generic"),
      B: spanish.t("error.tooManyAttempts"),
    });
  });
});
