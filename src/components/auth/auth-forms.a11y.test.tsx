// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmailOtpForm } from "./email-otp-form";
import { ForgotPasswordForm } from "./forgot-password-form";
import { MagicLinkForm } from "./magic-link-form";
import { ResendVerificationForm } from "./resend-verification-form";
import { ResetPasswordForm } from "./reset-password-form";
import { SignInForm } from "./sign-in-form";
import { SignUpForm } from "./sign-up-form";
import { TwoFactorForm } from "./two-factor-form";

// Accessibility checks shared by every auth form: labelled inputs with the
// right autocomplete hints, errors reachable from the field or as an alert,
// focus moved to the problem after a failed submit, and a submit button
// that reports its pending state.

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

// Every auth client call goes through `request`, so a test can hold it
// pending or make it fail. The real client would call the network.
const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth-client", () => {
  const call = (...args: unknown[]) => request(...args);
  return {
    authClient: {
      signIn: { email: call, username: call, magicLink: call, emailOtp: call },
      emailOtp: { sendVerificationOtp: call },
      signUp: { email: call },
      requestPasswordReset: call,
      resetPassword: call,
      sendVerificationEmail: call,
      twoFactor: { verifyTotp: call, verifyBackupCode: call },
      getLastUsedLoginMethod: () => null,
    },
  };
});

beforeEach(() => {
  window.history.replaceState({}, "", "/sign-in");
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

type Field = {
  label: string;
  autocomplete: string;
  /** A value that passes the form's own checks. */
  valid: string;
};

type FormCase = {
  name: string;
  element: () => ReactElement;
  fields: Field[];
  submit: string;
  pendingLabel: string;
  /** The error on the first field when the form is sent empty. */
  emptyError: string;
};

const PASSWORD = "a long enough password";

const forms: FormCase[] = [
  {
    name: "SignInForm",
    element: () => <SignInForm />,
    fields: [
      {
        label: "Email or username",
        autocomplete: "username",
        valid: "person@example.com",
      },
      {
        label: "Password",
        autocomplete: "current-password",
        valid: PASSWORD,
      },
    ],
    submit: "Sign in",
    pendingLabel: "Signing in…",
    emptyError: "Enter your email or username.",
  },
  {
    name: "SignUpForm",
    element: () => <SignUpForm />,
    fields: [
      { label: "Name", autocomplete: "name", valid: "Pat Person" },
      { label: "Email", autocomplete: "email", valid: "person@example.com" },
      { label: "Password", autocomplete: "new-password", valid: PASSWORD },
      {
        label: "Confirm password",
        autocomplete: "new-password",
        valid: PASSWORD,
      },
    ],
    submit: "Create account",
    pendingLabel: "Creating account…",
    emptyError: "Enter your name.",
  },
  {
    name: "ForgotPasswordForm",
    element: () => <ForgotPasswordForm />,
    fields: [
      { label: "Email", autocomplete: "email", valid: "person@example.com" },
    ],
    submit: "Send reset link",
    pendingLabel: "Sending…",
    emptyError: "Enter your email address.",
  },
  {
    name: "ResetPasswordForm",
    element: () => <ResetPasswordForm token="tok123" />,
    fields: [
      { label: "New password", autocomplete: "new-password", valid: PASSWORD },
      {
        label: "Confirm new password",
        autocomplete: "new-password",
        valid: PASSWORD,
      },
    ],
    submit: "Set new password",
    pendingLabel: "Saving…",
    emptyError: "Enter a password.",
  },
  {
    name: "TwoFactorForm",
    element: () => <TwoFactorForm />,
    fields: [
      {
        label: "Authentication code",
        autocomplete: "one-time-code",
        valid: "123456",
      },
    ],
    submit: "Verify",
    pendingLabel: "Checking…",
    emptyError: "Enter the code from your authenticator app.",
  },
  {
    name: "MagicLinkForm",
    element: () => <MagicLinkForm />,
    fields: [
      { label: "Email", autocomplete: "email", valid: "person@example.com" },
    ],
    submit: "Email me a sign-in link",
    pendingLabel: "Sending…",
    emptyError: "Enter your email address.",
  },
  {
    name: "EmailOtpForm",
    element: () => <EmailOtpForm />,
    fields: [
      { label: "Email", autocomplete: "email", valid: "person@example.com" },
    ],
    submit: "Email me a code",
    pendingLabel: "Sending…",
    emptyError: "Enter your email address.",
  },
  {
    name: "ResendVerificationForm",
    element: () => <ResendVerificationForm />,
    fields: [
      { label: "Email", autocomplete: "email", valid: "person@example.com" },
    ],
    submit: "Send a new link",
    pendingLabel: "Sending…",
    emptyError: "Enter your email address.",
  },
];

/** The text of every element an input's `aria-describedby` points at. */
function description(input: HTMLElement): string {
  return (input.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");
}

async function fillValid(user: UserEvent, form: FormCase) {
  for (const field of form.fields) {
    await user.type(screen.getByLabelText(field.label), field.valid);
  }
}

describe.each(forms)("$name", (form) => {
  function setup() {
    const user = userEvent.setup();
    render(form.element());
    return {
      user,
      submit: () =>
        user.click(screen.getByRole("button", { name: form.submit })),
    };
  }

  it("labels every input and sets its autocomplete value", () => {
    setup();
    for (const field of form.fields) {
      expect(
        screen.getByLabelText(field.label).getAttribute("autocomplete"),
        field.label,
      ).toBe(field.autocomplete);
    }
  });

  it("links field errors to the input and focuses the first invalid one", async () => {
    const { submit } = setup();

    await submit();

    const first = screen.getByLabelText(form.fields[0].label);
    expect(first.getAttribute("aria-invalid")).toBe("true");
    expect(description(first)).toContain(form.emptyError);
    expect(document.activeElement).toBe(first);
    // The error is reachable from the input itself, not only by its text.
    const errorText = screen.getByText(form.emptyError);
    expect(first.getAttribute("aria-describedby")).toContain(errorText.id);
    expect(request).not.toHaveBeenCalled();
  });

  it("announces a server error in an alert and moves focus to it", async () => {
    request.mockResolvedValue({
      data: null,
      error: { message: "The server said no.", status: 400 },
    });
    const { user, submit } = setup();

    await fillValid(user, form);
    await submit();

    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(alert.textContent).not.toBe(""));
    const focused = document.activeElement as HTMLElement;
    expect(alert.contains(focused)).toBe(true);
    expect(focused.textContent).toBe(alert.textContent);
    expect(focused.getAttribute("tabindex")).toBe("-1");
  });

  it("moves focus to the alert again when the same error comes back", async () => {
    request.mockResolvedValue({
      data: null,
      error: { message: "The server said no.", status: 400 },
    });
    const { user, submit } = setup();

    await fillValid(user, form);
    await submit();
    const alert = await screen.findByRole("alert");
    await waitFor(() =>
      expect(alert.contains(document.activeElement)).toBe(true),
    );

    await submit();
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByRole("alert").contains(document.activeElement)).toBe(
        true,
      ),
    );
  });

  it("marks the submit button busy while the request is pending", async () => {
    let resolve!: (value: unknown) => void;
    request.mockReturnValue(new Promise((r) => (resolve = r)));
    const { user, submit } = setup();

    const idle = screen.getByRole("button", { name: form.submit });
    expect(idle.getAttribute("aria-busy")).toBeNull();

    await fillValid(user, form);
    await submit();

    const busy = screen.getByRole("button", { name: form.pendingLabel });
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(busy).toHaveProperty("disabled", true);

    resolve({ data: null, error: { message: "The server said no." } });
    const ready = await screen.findByRole("button", { name: form.submit });
    expect(ready.getAttribute("aria-busy")).toBeNull();
    expect(ready).toHaveProperty("disabled", false);
  });
});
