// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ForgotPasswordForm } from "./forgot-password-form";

// The real client would call the network; tests drive its result instead.
const requestPasswordReset = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    requestPasswordReset: (...args: unknown[]) => requestPasswordReset(...args),
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup() {
  const user = userEvent.setup();
  render(<ForgotPasswordForm />);
  return {
    user,
    email: screen.getByLabelText("Email"),
    submit: () =>
      user.click(screen.getByRole("button", { name: "Send reset link" })),
  };
}

const CONFIRMATION =
  /If that address has an account, a reset link is on its way/;

describe("ForgotPasswordForm", () => {
  it("labels the email input and sets autocomplete", () => {
    const { email } = setup();

    expect(email).toHaveProperty("type", "email");
    expect(email.getAttribute("autocomplete")).toBe("email");
  });

  it("validates the email before calling the server", async () => {
    const { user, email, submit } = setup();

    await user.type(email, "not-an-email");
    await submit();

    expect(screen.getByText(/valid email address/)).toBeTruthy();
    expect(document.activeElement).toBe(email);
    expect(requestPasswordReset).not.toHaveBeenCalled();
  });

  it("sends the trimmed email with the reset page as redirect", async () => {
    requestPasswordReset.mockResolvedValue({
      data: { status: true },
      error: null,
    });
    const { user, email, submit } = setup();

    await user.type(email, "  ada@example.com ");
    await submit();

    expect(await screen.findByText(CONFIRMATION)).toBeTruthy();
    expect(requestPasswordReset).toHaveBeenCalledWith({
      email: "ada@example.com",
      redirectTo: "/reset-password",
    });
  });

  it("shows the same confirmation whatever the server knows", async () => {
    // The server answers the same for unknown emails; so does the form.
    requestPasswordReset.mockResolvedValue({
      data: { status: true, message: "anything" },
      error: null,
    });
    const { user, email, submit } = setup();

    await user.type(email, "nobody@example.com");
    await submit();

    const status = await screen.findByRole("status");
    expect(status.textContent).toMatch(CONFIRMATION);
    expect(status.textContent).not.toContain("anything");
  });

  it("shows API errors in the alert and no confirmation", async () => {
    requestPasswordReset.mockResolvedValue({
      data: null,
      error: { message: "Too many requests", status: 429 },
    });
    const { user, email, submit } = setup();

    await user.type(email, "ada@example.com");
    await submit();

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Too many attempts. Wait a moment and try again.",
    );
    expect(screen.queryByText(CONFIRMATION)).toBeNull();
  });

  it("shows a generic error when the request throws", async () => {
    requestPasswordReset.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user, email, submit } = setup();

    await user.type(email, "ada@example.com");
    await submit();

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Something went wrong. Please try again.",
    );
    expect(
      screen.getByRole("button", { name: "Send reset link" }),
    ).toHaveProperty("disabled", false);
  });
});
