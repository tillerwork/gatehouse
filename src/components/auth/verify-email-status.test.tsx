// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VerifyEmailStatus } from "./verify-email-status";

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({ useSearchParams: () => search }));
vi.mock("@/lib/auth-client", () => ({ authClient: {} }));

afterEach(() => {
  cleanup();
  search = new URLSearchParams();
});

function renderWith(query: string) {
  search = new URLSearchParams(query);
  render(<VerifyEmailStatus />);
  return screen.getByRole("heading", { level: 1 }).textContent;
}

const resendButton = () =>
  screen.queryByRole("button", { name: "Send a new link" });

describe("VerifyEmailStatus", () => {
  it("asks the user to check their inbox right after sign-up", () => {
    expect(renderWith("")).toBe("Check your inbox");
    expect(resendButton()).toBeTruthy();
  });

  it("confirms a verified email and offers to sign in", () => {
    expect(renderWith("status=verified")).toBe("Email verified");
    expect(
      screen.getByRole("link", { name: "Sign in" }).getAttribute("href"),
    ).toBe("/sign-in");
    expect(resendButton()).toBeNull();
  });

  it("explains an expired link and offers a new one", () => {
    expect(renderWith("status=verified&error=TOKEN_EXPIRED")).toBe(
      "This link has expired",
    );
    expect(screen.getByText(/work for one hour/)).toBeTruthy();
    expect(resendButton()).toBeTruthy();
  });

  it("explains an invalid link and offers a new one", () => {
    expect(renderWith("status=verified&error=INVALID_TOKEN")).toBe(
      "This link is not valid",
    );
    expect(resendButton()).toBeTruthy();
  });

  it("never shows success when the link failed", () => {
    renderWith("status=verified&error=INVALID_TOKEN");

    expect(screen.queryByText("Email verified")).toBeNull();
  });
});
