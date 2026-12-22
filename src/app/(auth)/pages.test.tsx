// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SignInPage, { metadata as signInMetadata } from "./sign-in/page";
import SignUpPage, { metadata as signUpMetadata } from "./sign-up/page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/auth-client", () => ({ authClient: {} }));

afterEach(cleanup);

describe("sign-in page", () => {
  it("has a heading, the form and a link to sign up", () => {
    render(<SignInPage />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Sign in",
    );
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Create one" }).getAttribute("href"),
    ).toBe("/sign-up");
    expect(signInMetadata.title).toBe("Sign in · Gatehouse");
  });
});

describe("sign-up page", () => {
  it("has a heading, the form and a link to sign in", () => {
    render(<SignUpPage />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Create an account",
    );
    const form = screen
      .getByRole("button", { name: "Create account" })
      .closest("form") as HTMLFormElement;
    expect(within(form).getAllByRole("textbox")).toHaveLength(2);
    expect(
      screen.getByRole("link", { name: "Sign in" }).getAttribute("href"),
    ).toBe("/sign-in");
    expect(signUpMetadata.title).toBe("Create an account · Gatehouse");
  });
});

describe("form accessibility", () => {
  it.each([
    ["sign in", SignInPage],
    ["sign up", SignUpPage],
  ])("every input on the %s page has a label", (_name, Page) => {
    const { container } = render(<Page />);

    const inputs = container.querySelectorAll("input");
    expect(inputs.length).toBeGreaterThan(0);
    for (const input of inputs) {
      expect(input.labels?.length, `input ${input.name}`).toBe(1);
      expect(input.labels?.[0].textContent?.trim()).not.toBe("");
    }
  });
});
