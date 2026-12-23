// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SignInPage, { metadata as signInMetadata } from "./sign-in/page";
import SignUpPage, { metadata as signUpMetadata } from "./sign-up/page";
import VerifyEmailPage, {
  metadata as verifyEmailMetadata,
} from "./verify-email/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/auth-client", () => ({ authClient: {} }));
// The social buttons read env on the server; they have their own tests.
vi.mock("@/components/auth/social-sign-in", () => ({
  SocialSignIn: () => <div data-testid="social-sign-in" />,
}));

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

describe("verify-email page", () => {
  it("tells a new user to check their inbox and offers a new link", async () => {
    render(<VerifyEmailPage />);

    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe(
      "Check your inbox",
    );
    expect(
      screen.getByRole("button", { name: "Send a new link" }),
    ).toBeTruthy();
    expect(verifyEmailMetadata.title).toBe("Verify your email · Gatehouse");
  });
});

describe("social sign-in", () => {
  it.each([
    ["sign in", SignInPage, "Sign in"],
    ["sign up", SignUpPage, "Create account"],
  ])(
    "the %s page shows the social buttons above the form",
    (_name, Page, submit) => {
      render(<Page />);

      const social = screen.getByTestId("social-sign-in");
      const form = screen.getByRole("button", { name: submit }).closest("form");
      expect(form).toBeTruthy();
      expect(
        social.compareDocumentPosition(form!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    },
  );
});

describe("form accessibility", () => {
  it.each([
    ["sign in", SignInPage],
    ["sign up", SignUpPage],
    ["verify email", VerifyEmailPage],
  ])("every input on the %s page has a label", async (_name, Page) => {
    const { container } = render(<Page />);
    await screen.findAllByRole("button");

    const inputs = container.querySelectorAll("input");
    expect(inputs.length).toBeGreaterThan(0);
    for (const input of inputs) {
      expect(input.labels?.length, `input ${input.name}`).toBe(1);
      expect(input.labels?.[0].textContent?.trim()).not.toBe("");
    }
  });
});
