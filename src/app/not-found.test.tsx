// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import NotFound, { metadata } from "./not-found";

// The real client would call the network; tests set the session instead.
type SessionState = { data: { user: { name: string } } | null };
const mocks = vi.hoisted(() => ({
  session: { data: null } as SessionState,
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => mocks.session },
}));

afterEach(() => {
  cleanup();
  mocks.session = { data: null };
});

describe("not-found page", () => {
  it("says the page was not found", () => {
    render(<NotFound />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Page not found" }),
    ).toBeTruthy();
    expect(screen.getByText("404")).toBeTruthy();
  });

  it("has its own title", () => {
    expect(metadata.title).toBe("Page not found · Gatehouse");
  });

  it("links signed-out visitors home but not to the dashboard", () => {
    render(<NotFound />);

    expect(
      screen
        .getByRole("link", { name: "Go to the home page" })
        .getAttribute("href"),
    ).toBe("/");
    expect(screen.queryByRole("link", { name: "Go to your dashboard" })).toBe(
      null,
    );
  });

  it("links signed-in users to the dashboard too", () => {
    mocks.session = { data: { user: { name: "Ada" } } };

    render(<NotFound />);

    expect(
      screen.getByRole("link", { name: "Go to the home page" }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Go to your dashboard" })
        .getAttribute("href"),
    ).toBe("/dashboard");
  });
});
