// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChangeEmailNotice } from "./change-email-notice";

const search = vi.hoisted(() => ({ current: "" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search.current),
}));

afterEach(() => {
  cleanup();
  search.current = "";
});

describe("ChangeEmailNotice", () => {
  it("shows nothing on a normal visit", () => {
    const { container } = render(<ChangeEmailNotice />);

    expect(container.innerHTML).toBe("");
  });

  it("confirms a change that worked", () => {
    search.current = "?email=changed";
    render(<ChangeEmailNotice />);

    expect(screen.getByRole("status").textContent).toContain("Email changed");
  });

  it("explains an expired link and that nothing changed", () => {
    search.current = "?email=changed&error=TOKEN_EXPIRED";
    render(<ChangeEmailNotice />);

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("That link has expired");
    expect(alert.textContent).toContain("Your email has not changed");
  });

  it("explains an invalid or used link and that nothing changed", () => {
    search.current = "?email=changed&error=INVALID_TOKEN";
    render(<ChangeEmailNotice />);

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("That link is not valid");
    expect(alert.textContent).toContain("Your email has not changed");
  });
});
