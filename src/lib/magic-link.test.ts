import { describe, expect, it } from "vitest";
import {
  isMagicLinkError,
  MAGIC_LINK_ERROR_PATH,
  MAGIC_LINK_TOKEN_TTL_SECONDS,
  magicLinkErrorMessage,
  withMagicLinkCallbacks,
} from "./magic-link";
import { isBanned } from "./magic-link-plugin";

const LINK =
  "http://localhost:3000/api/auth/magic-link/verify?token=abc&callbackURL=%2Fsettings";

function callbacks(url: string) {
  return new URL(withMagicLinkCallbacks(url)).searchParams;
}

describe("magic link settings", () => {
  it("expire links after 10 minutes and fail back to the sign-in page", () => {
    expect(MAGIC_LINK_TOKEN_TTL_SECONDS).toBe(600);
    expect(MAGIC_LINK_ERROR_PATH).toBe("/sign-in?via=magic-link");
  });
});

describe("withMagicLinkCallbacks", () => {
  it("keeps the token and a same-site callback path", () => {
    const params = callbacks(LINK);

    expect(params.get("token")).toBe("abc");
    expect(params.get("callbackURL")).toBe("/settings");
  });

  it("always sends failures to the sign-in page", () => {
    const params = callbacks(
      `${LINK}&errorCallbackURL=${encodeURIComponent("/somewhere")}`,
    );

    expect(params.get("errorCallbackURL")).toBe(MAGIC_LINK_ERROR_PATH);
  });

  it("drops the new-user callback, as links never create accounts", () => {
    const params = callbacks(`${LINK}&newUserCallbackURL=%2Fwelcome`);

    expect(params.has("newUserCallbackURL")).toBe(false);
  });

  it.each([
    "https://evil.example/phish",
    "http://localhost:3000/settings",
    "//evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
  ])("replaces the callback %s with /dashboard", (callback) => {
    const url = new URL(LINK);
    url.searchParams.set("callbackURL", callback);

    expect(callbacks(url.toString()).get("callbackURL")).toBe("/dashboard");
  });

  it("uses /dashboard when there is no callback", () => {
    const url = new URL(LINK);
    url.searchParams.delete("callbackURL");

    expect(callbacks(url.toString()).get("callbackURL")).toBe("/dashboard");
  });
});

describe("isMagicLinkError", () => {
  it("is true only for an error that came back from a sign-in link", () => {
    expect(isMagicLinkError("?via=magic-link&error=INVALID_TOKEN")).toBe(true);
    expect(isMagicLinkError("?error=access_denied")).toBe(false);
    expect(isMagicLinkError("?via=magic-link")).toBe(false);
    expect(isMagicLinkError("?via=other&error=INVALID_TOKEN")).toBe(false);
  });
});

describe("magicLinkErrorMessage", () => {
  it("explains a used or expired link", () => {
    expect(magicLinkErrorMessage("?via=magic-link&error=INVALID_TOKEN")).toBe(
      "That sign-in link has expired or was already used. Ask for a new one.",
    );
  });

  it("explains that two-factor accounts sign in with a password", () => {
    expect(
      magicLinkErrorMessage("?via=magic-link&error=TWO_FACTOR_REQUIRED"),
    ).toMatch(/two-factor authentication.*password and code/);
  });

  it("explains a banned account", () => {
    expect(magicLinkErrorMessage("?via=magic-link&error=BANNED_USER")).toMatch(
      /suspended/,
    );
  });

  it("never shows the code from the URL verbatim", () => {
    const message = magicLinkErrorMessage(
      new URLSearchParams({ via: "magic-link", error: "<b>Call 555-0100</b>" }),
    );

    expect(message).toBe(
      "That sign-in link did not work. Ask for a new one, or sign in another way.",
    );
  });

  it("is null for OAuth errors and pages without an error", () => {
    expect(magicLinkErrorMessage("?error=access_denied")).toBeNull();
    expect(magicLinkErrorMessage("")).toBeNull();
  });
});

describe("isBanned", () => {
  const base = { id: "u1", email: "a@example.test", name: "A" };
  const now = Date.UTC(2026, 0, 1);

  it("is false for an account that is not banned", () => {
    expect(isBanned({ ...base, banned: false }, now)).toBe(false);
    expect(isBanned({ ...base, banned: null }, now)).toBe(false);
  });

  it("is true for a ban without an end, or one that has not ended", () => {
    expect(isBanned({ ...base, banned: true }, now)).toBe(true);
    expect(
      isBanned({ ...base, banned: true, banExpires: new Date(now + 1) }, now),
    ).toBe(true);
  });

  it("is false once the ban has ended", () => {
    expect(
      isBanned({ ...base, banned: true, banExpires: new Date(now - 1) }, now),
    ).toBe(false);
  });
});
