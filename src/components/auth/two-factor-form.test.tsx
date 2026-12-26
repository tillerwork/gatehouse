// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TwoFactorForm } from "./two-factor-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

// The real client would call the network; tests drive its result instead.
const verifyTotp = vi.fn();
const verifyBackupCode = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    twoFactor: {
      verifyTotp: (...args: unknown[]) => verifyTotp(...args),
      verifyBackupCode: (...args: unknown[]) => verifyBackupCode(...args),
    },
  },
}));

beforeEach(() => {
  window.history.replaceState({}, "", "/two-factor");
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup() {
  const user = userEvent.setup();
  render(<TwoFactorForm />);
  return { user };
}

describe("TwoFactorForm", () => {
  it("asks for the app code with one-time-code autofill", () => {
    setup();

    const input = screen.getByLabelText("Authentication code");
    expect(input.getAttribute("autocomplete")).toBe("one-time-code");
    expect(input.getAttribute("inputmode")).toBe("numeric");
  });

  it("checks the code format before calling the server", async () => {
    const { user } = setup();

    await user.type(screen.getByLabelText("Authentication code"), "12ab");
    await user.click(screen.getByRole("button", { name: "Verify" }));

    expect(
      screen.getByText("Enter the 6-digit code from your authenticator app."),
    ).toBeTruthy();
    expect(verifyTotp).not.toHaveBeenCalled();
  });

  it("sends the code and goes on to the callbackURL", async () => {
    window.history.replaceState({}, "", "/two-factor?callbackURL=%2Fsettings");
    verifyTotp.mockResolvedValue({ data: { token: "t" }, error: null });
    const { user } = setup();

    await user.type(screen.getByLabelText("Authentication code"), "123 456");
    await user.click(screen.getByRole("button", { name: "Verify" }));

    expect(verifyTotp).toHaveBeenCalledWith({ code: "123456" });
    expect(push).toHaveBeenCalledWith("/settings");
  });

  it("never follows an off-site callbackURL", async () => {
    window.history.replaceState(
      {},
      "",
      "/two-factor?callbackURL=https%3A%2F%2Fevil.example",
    );
    verifyTotp.mockResolvedValue({ data: { token: "t" }, error: null });
    const { user } = setup();

    await user.type(screen.getByLabelText("Authentication code"), "123456");
    await user.click(screen.getByRole("button", { name: "Verify" }));

    expect(push).toHaveBeenCalledWith("/dashboard");
  });

  it("shows a wrong code and stays on the page", async () => {
    verifyTotp.mockResolvedValue({
      data: null,
      error: { status: 401, code: "INVALID_CODE", message: "Invalid code" },
    });
    const { user } = setup();

    await user.type(screen.getByLabelText("Authentication code"), "000000");
    await user.click(screen.getByRole("button", { name: "Verify" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "That code is not right. Check your app and try again.",
    );
    expect(push).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Verify" }).hasAttribute("disabled"),
    ).toBe(false);
    expect(screen.queryByRole("link", { name: "Back to sign in" })).toBeNull();
  });

  it("sends the user back to sign in when the pending sign-in expired", async () => {
    verifyTotp.mockResolvedValue({
      data: null,
      error: { status: 401, code: "INVALID_TWO_FACTOR_COOKIE" },
    });
    const { user } = setup();

    await user.type(screen.getByLabelText("Authentication code"), "123456");
    await user.click(screen.getByRole("button", { name: "Verify" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(
      /sign-in has expired/,
    );
    expect(
      screen
        .getByRole("link", { name: "Back to sign in" })
        .getAttribute("href"),
    ).toBe("/sign-in");
  });

  it("accepts a backup code instead", async () => {
    verifyBackupCode.mockResolvedValue({ data: { token: "t" }, error: null });
    const { user } = setup();

    await user.click(screen.getByRole("button", { name: "Use a backup code" }));
    await user.type(screen.getByLabelText("Backup code"), " abcde-12345 ");
    await user.click(screen.getByRole("button", { name: "Verify" }));

    expect(verifyBackupCode).toHaveBeenCalledWith({ code: "abcde-12345" });
    expect(verifyTotp).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith("/dashboard");

    await user.click(
      screen.getByRole("button", { name: "Use your authenticator app" }),
    );
    expect(screen.getByLabelText("Authentication code")).toBeTruthy();
  });

  it("shows a used backup code", async () => {
    verifyBackupCode.mockResolvedValue({
      data: null,
      error: { status: 401, code: "INVALID_BACKUP_CODE" },
    });
    const { user } = setup();

    await user.click(screen.getByRole("button", { name: "Use a backup code" }));
    await user.type(screen.getByLabelText("Backup code"), "abcde-12345");
    await user.click(screen.getByRole("button", { name: "Verify" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(
      /already been used/,
    );
    expect(push).not.toHaveBeenCalled();
  });
});
