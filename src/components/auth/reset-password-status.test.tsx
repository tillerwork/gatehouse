// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResetPasswordStatus } from "./reset-password-status";

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({ useSearchParams: () => search }));
vi.mock("@/lib/auth-client", () => ({ authClient: {} }));

afterEach(() => {
  cleanup();
  search = new URLSearchParams();
});

function renderWith(query: string) {
  search = new URLSearchParams(query);
  render(<ResetPasswordStatus />);
  return screen.getByRole("heading", { level: 1 }).textContent;
}

describe("ResetPasswordStatus", () => {
  it("asks for a new password when the link carries a token", () => {
    expect(renderWith("?token=tok123")).toBe("Choose a new password");
    expect(screen.getByLabelText("New password")).toBeTruthy();
  });

  it("explains a bad link and offers a new one", () => {
    expect(renderWith("?error=INVALID_TOKEN")).toBe("This link is not valid");
    expect(screen.queryByLabelText("New password")).toBeNull();
    expect(
      screen
        .getByRole("link", { name: "Ask for a new link" })
        .getAttribute("href"),
    ).toBe("/forgot-password");
  });

  it("treats a page opened without a token as a bad link", () => {
    expect(renderWith("")).toBe("This link is not valid");
  });
});
