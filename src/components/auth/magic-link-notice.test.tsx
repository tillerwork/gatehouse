// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MagicLinkNotice } from "./magic-link-notice";

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useSearchParams: () => search,
}));

afterEach(() => {
  cleanup();
  search = new URLSearchParams();
});

describe("MagicLinkNotice", () => {
  it("explains a used or expired link", () => {
    search = new URLSearchParams("via=magic-link&error=INVALID_TOKEN");

    render(<MagicLinkNotice />);

    expect(screen.getByRole("alert").textContent).toBe(
      "That sign-in link has expired or was already used. Ask for a new one.",
    );
  });

  it("explains that two-factor accounts use their password", () => {
    search = new URLSearchParams("via=magic-link&error=TWO_FACTOR_REQUIRED");

    render(<MagicLinkNotice />);

    expect(screen.getByRole("alert").textContent).toMatch(
      /two-factor authentication/,
    );
  });

  it("stays empty for OAuth errors, which the social buttons show", () => {
    search = new URLSearchParams("error=access_denied");

    render(<MagicLinkNotice />);

    expect(screen.getByRole("alert").textContent).toBe("");
  });
});
