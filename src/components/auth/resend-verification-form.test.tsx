// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResendVerificationForm } from "./resend-verification-form";

// The real client would call the network; tests drive its result instead.
const sendVerificationEmail = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    sendVerificationEmail: (...args: unknown[]) =>
      sendVerificationEmail(...args),
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup() {
  const user = userEvent.setup();
  render(<ResendVerificationForm />);
  return {
    user,
    email: screen.getByLabelText("Email"),
    submit: () =>
      user.click(screen.getByRole("button", { name: "Send a new link" })),
  };
}

const CONFIRMATION = /If that address has an account waiting for verification/;

describe("ResendVerificationForm", () => {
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
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("sends the trimmed email and shows a neutral confirmation", async () => {
    sendVerificationEmail.mockResolvedValue({
      data: { status: true },
      error: null,
    });
    const { user, email, submit } = setup();

    await user.type(email, "  ada@example.com ");
    await submit();

    expect(await screen.findByText(CONFIRMATION)).toBeTruthy();
    expect(sendVerificationEmail).toHaveBeenCalledWith({
      email: "ada@example.com",
    });
  });

  it("shows API errors in the alert and no confirmation", async () => {
    sendVerificationEmail.mockResolvedValue({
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
    sendVerificationEmail.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user, email, submit } = setup();

    await user.type(email, "ada@example.com");
    await submit();

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Something went wrong. Please try again.",
    );
    expect(
      screen.getByRole("button", { name: "Send a new link" }),
    ).toHaveProperty("disabled", false);
  });
});
