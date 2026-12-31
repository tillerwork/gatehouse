// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SignInPage, { metadata as signInMetadata } from "./sign-in/page";
import SignUpPage, { metadata as signUpMetadata } from "./sign-up/page";
import ForgotPasswordPage, {
  metadata as forgotPasswordMetadata,
} from "./forgot-password/page";
import ResetPasswordPage, {
  metadata as resetPasswordMetadata,
} from "./reset-password/page";
import TwoFactorPage, {
  metadata as twoFactorMetadata,
} from "./two-factor/page";
import VerifyEmailPage, {
  metadata as verifyEmailMetadata,
} from "./verify-email/page";

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => search,
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: { getLastUsedLoginMethod: () => null },
}));
// The social buttons read env on the server; they have their own tests.
vi.mock("@/components/auth/social-sign-in", () => ({
  SocialSignIn: () => <div data-testid="social-sign-in" />,
}));

afterEach(() => {
  cleanup();
  search = new URLSearchParams();
});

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

  it("offers a sign-in link by email", () => {
    render(<SignInPage />);

    const form = screen.getByRole("form", {
      name: "Sign in without a password",
    });
    expect(
      within(form).getByRole("button", { name: "Email me a sign-in link" }),
    ).toBeTruthy();
    expect(within(form).getByLabelText("Email").id).toBe("magic-link-email");
  });

  it("offers a sign-in code by email", () => {
    render(<SignInPage />);

    const form = screen.getByRole("form", { name: "Sign in with a code" });
    expect(
      within(form).getByRole("button", { name: "Email me a code" }),
    ).toBeTruthy();
    expect(within(form).getByLabelText("Email").id).toBe("email-otp-email");
  });

  it("offers a passkey sign-in when the browser supports passkeys", () => {
    vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});
    try {
      render(<SignInPage />);

      expect(
        screen.getByRole("button", { name: "Sign in with a passkey" }),
      ).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("leaves the passkey button out when the browser has no passkeys", () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    try {
      render(<SignInPage />);

      expect(
        screen.queryByRole("button", { name: "Sign in with a passkey" }),
      ).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("explains why a sign-in link did not work", () => {
    search = new URLSearchParams("via=magic-link&error=INVALID_TOKEN");

    render(<SignInPage />);

    expect(
      screen.getByText(
        "That sign-in link has expired or was already used. Ask for a new one.",
      ),
    ).toBeTruthy();
  });

  it("links to the forgot-password page", () => {
    render(<SignInPage />);

    expect(
      screen
        .getByRole("link", { name: "Forgot your password?" })
        .getAttribute("href"),
    ).toBe("/forgot-password");
  });
});

describe("two-factor page", () => {
  it("has a heading, the code field and a backup-code option", () => {
    render(<TwoFactorPage />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Two-factor authentication",
    );
    expect(screen.getByLabelText("Authentication code")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Verify" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Use a backup code" }),
    ).toBeTruthy();
    expect(twoFactorMetadata.title).toBe(
      "Two-factor authentication · Gatehouse",
    );
  });
});

describe("forgot-password page", () => {
  it("has a heading, the form and a link back to sign in", () => {
    render(<ForgotPasswordPage />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Forgot your password?",
    );
    expect(
      screen.getByRole("button", { name: "Send reset link" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Sign in" }).getAttribute("href"),
    ).toBe("/sign-in");
    expect(forgotPasswordMetadata.title).toBe("Forgot password · Gatehouse");
  });
});

describe("reset-password page", () => {
  it("asks for a new password when the link carries a token", async () => {
    search = new URLSearchParams("token=tok123");
    render(<ResetPasswordPage />);

    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe(
      "Choose a new password",
    );
    expect(resetPasswordMetadata.title).toBe("Reset password · Gatehouse");
  });

  it("never sends the token on in a Referer header", () => {
    expect(resetPasswordMetadata.referrer).toBe("no-referrer");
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
    ["forgot password", ForgotPasswordPage],
    ["reset password", ResetPasswordPage],
    ["two-factor", TwoFactorPage],
  ])("every input on the %s page has a label", async (_name, Page) => {
    search = new URLSearchParams("token=tok123");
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
