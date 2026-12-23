// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResetPasswordForm } from "./reset-password-form";

// The real client would call the network; tests drive its result instead.
const resetPassword = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    resetPassword: (...args: unknown[]) => resetPassword(...args),
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const GOOD = "a long enough password";

function setup(token = "tok123") {
  const user = userEvent.setup();
  render(<ResetPasswordForm token={token} />);
  return {
    user,
    password: screen.getByLabelText("New password"),
    confirm: screen.getByLabelText("Confirm new password"),
    submit: () =>
      user.click(screen.getByRole("button", { name: "Set new password" })),
  };
}

describe("ResetPasswordForm", () => {
  it("labels both inputs as new passwords", () => {
    const { password, confirm } = setup();

    for (const input of [password, confirm]) {
      expect(input).toHaveProperty("type", "password");
      expect(input.getAttribute("autocomplete")).toBe("new-password");
    }
  });

  it("checks length and match before calling the server", async () => {
    const { user, password, confirm, submit } = setup();

    await user.type(password, "short");
    await user.type(confirm, "different");
    await submit();

    expect(screen.getByText(/Use at least 12 characters/)).toBeTruthy();
    expect(screen.getByText("Passwords do not match.")).toBeTruthy();
    expect(document.activeElement).toBe(password);
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it("sends the new password with the token and confirms", async () => {
    resetPassword.mockResolvedValue({ data: { status: true }, error: null });
    const { user, password, confirm, submit } = setup("tok123");

    await user.type(password, GOOD);
    await user.type(confirm, GOOD);
    await submit();

    expect((await screen.findByRole("status")).textContent).toMatch(
      /signed out on every device/,
    );
    expect(resetPassword).toHaveBeenCalledWith({
      newPassword: GOOD,
      token: "tok123",
    });
    expect(
      screen.getByRole("link", { name: "Sign in" }).getAttribute("href"),
    ).toBe("/sign-in");
    expect(screen.queryByLabelText("New password")).toBeNull();
  });

  it("offers a new link when the token is used or expired", async () => {
    resetPassword.mockResolvedValue({
      data: null,
      error: { code: "INVALID_TOKEN", message: "Invalid token", status: 400 },
    });
    const { user, password, confirm, submit } = setup();

    await user.type(password, GOOD);
    await user.type(confirm, GOOD);
    await submit();

    expect((await screen.findByRole("alert")).textContent).toMatch(
      /expired or was already used/,
    );
    expect(
      screen
        .getByRole("link", { name: "Ask for a new link" })
        .getAttribute("href"),
    ).toBe("/forgot-password");
  });

  it("shows other API errors and keeps the form", async () => {
    resetPassword.mockResolvedValue({
      data: null,
      error: { message: "Password too short", status: 400 },
    });
    const { user, password, confirm, submit } = setup();

    await user.type(password, GOOD);
    await user.type(confirm, GOOD);
    await submit();

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Password too short",
    );
    expect(
      screen.getByRole("button", { name: "Set new password" }),
    ).toHaveProperty("disabled", false);
  });

  it("shows a generic error when the request throws", async () => {
    resetPassword.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user, password, confirm, submit } = setup();

    await user.type(password, GOOD);
    await user.type(confirm, GOOD);
    await submit();

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Something went wrong. Please try again.",
    );
  });
});
