// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  LAST_LOGIN_METHOD_COOKIE_NAME,
  LAST_USED_LABEL,
  type SignInOption,
} from "@/lib/last-login-method";
import { LastUsedMarker } from "./last-used-marker";

/**
 * Uses the real `authClient`, so `getLastUsedLoginMethod()` reads the cookie
 * the server's `lastLoginMethod` plugin sets, by the app's cookie name.
 */

function setCookie(value: string) {
  document.cookie = `${LAST_LOGIN_METHOD_COOKIE_NAME}=${value}; path=/`;
}

function clearCookie() {
  document.cookie = `${LAST_LOGIN_METHOD_COOKIE_NAME}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
}

const OPTIONS: SignInOption[] = [
  "password",
  "github",
  "google",
  "magic-link",
  "email-otp",
  "passkey",
];

function renderAll() {
  return render(
    <>
      {OPTIONS.map((option) => (
        <LastUsedMarker key={option} option={option}>
          {(describedBy) => (
            <button type="button" aria-describedby={describedBy}>
              {option}
            </button>
          )}
        </LastUsedMarker>
      ))}
    </>,
  );
}

afterEach(() => {
  cleanup();
  clearCookie();
});

describe("LastUsedMarker", () => {
  it.each([
    ["email", "password"],
    ["username", "password"],
    ["github", "github"],
    ["google", "google"],
    ["magic-link", "magic-link"],
    ["email-otp", "email-otp"],
    ["passkey", "passkey"],
  ] as const)(
    "marks %s as the %s option, announced with its control",
    (cookie, option) => {
      setCookie(cookie);
      renderAll();

      expect(screen.getAllByText(LAST_USED_LABEL)).toHaveLength(1);
      const marked = screen.getByRole("button", {
        description: LAST_USED_LABEL,
      });
      expect(marked.textContent).toBe(option);
      for (const other of OPTIONS.filter((o) => o !== option)) {
        expect(
          screen
            .getByRole("button", { name: other })
            .getAttribute("aria-describedby"),
        ).toBeNull();
      }
    },
  );

  it("shows nothing when there is no cookie", () => {
    renderAll();

    expect(screen.queryByText(LAST_USED_LABEL)).toBeNull();
    for (const button of screen.getAllByRole("button")) {
      expect(button.getAttribute("aria-describedby")).toBeNull();
    }
  });

  it.each([
    "",
    "Email",
    "github%20",
    "facebook",
    "password",
    "siwe",
    encodeURIComponent('<img src=x onerror="alert(1)">'),
    encodeURIComponent("Last used by someone else"),
  ])("shows nothing, and never the value, for the cookie %j", (value) => {
    setCookie(value);
    const { container } = renderAll();

    expect(screen.queryByText(LAST_USED_LABEL)).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe(OPTIONS.join(""));
  });
});
