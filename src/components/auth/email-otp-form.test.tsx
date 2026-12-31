// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmailOtpForm } from "./email-otp-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

// The real client would call the network; tests drive its results instead.
const sendVerificationOtp = vi.fn();
const signInEmailOtp = vi.fn();
// The cookie value `authClient.getLastUsedLoginMethod()` returns.
const lastUsed = vi.hoisted(() => ({ value: null as string | null }));
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    emailOtp: {
      sendVerificationOtp: (...args: unknown[]) => sendVerificationOtp(...args),
    },
    signIn: {
      emailOtp: (...args: unknown[]) => signInEmailOtp(...args),
    },
    getLastUsedLoginMethod: () => lastUsed.value,
  },
}));

const SENT = { data: { success: true }, error: null };

beforeEach(() => {
  window.history.replaceState({}, "", "/sign-in");
});

afterEach(() => {
  lastUsed.value = null;
  cleanup();
  vi.clearAllMocks();
});

function setup() {
  const user = userEvent.setup();
  render(<EmailOtpForm />);
  return {
    user,
    email: () => screen.getByLabelText("Email"),
    code: () => screen.getByLabelText("Code"),
    askForCode: () =>
      user.click(screen.getByRole("button", { name: "Email me a code" })),
    signIn: () => user.click(screen.getByRole("button", { name: "Sign in" })),
  };
}

/** Fills in the email step and opens the code step. */
async function openCodeStep(email = "ada@example.com") {
  sendVerificationOtp.mockResolvedValue(SENT);
  const form = setup();
  await form.user.type(form.email(), email);
  await form.askForCode();
  await screen.findByLabelText("Code");
  return form;
}

describe("EmailOtpForm, email step", () => {
  it("is a labelled form with an email field and a hint", () => {
    const { email } = setup();

    expect(
      screen.getByRole("form", { name: "Sign in with a code" }),
    ).toBeTruthy();
    expect(email()).toHaveProperty("type", "email");
    expect(email().getAttribute("autocomplete")).toBe("email");
    expect(
      screen.getByText("We'll email you a 6-digit code to enter here."),
    ).toBeTruthy();
  });

  it("checks the email before sending anything", async () => {
    const { user, email, askForCode } = setup();

    await user.type(email(), "not-an-email");
    await askForCode();

    expect(sendVerificationOtp).not.toHaveBeenCalled();
    expect(email().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(email());
  });

  it("asks for a sign-in code and opens the code step, focused on the code", async () => {
    sendVerificationOtp.mockResolvedValue(SENT);
    const { user, email, askForCode, code } = setup();

    await user.type(email(), "  ada@example.com ");
    await askForCode();

    expect(sendVerificationOtp).toHaveBeenCalledWith({
      email: "ada@example.com",
      type: "sign-in",
    });
    expect(
      await screen.findByRole("form", { name: "Enter your code" }),
    ).toBeTruthy();
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Check your inbox");
    expect(status.textContent).toContain(
      "If ada@example.com has an account, a 6-digit code is on its way. It works once, for 5 minutes.",
    );
    await waitFor(() => expect(document.activeElement).toBe(code()));
  });

  it("stays on the email step and shows a rate-limit error", async () => {
    sendVerificationOtp.mockResolvedValue({
      data: null,
      error: { status: 429, message: "Too many requests" },
    });
    const { user, email, askForCode } = setup();

    await user.type(email(), "ada@example.com");
    await askForCode();

    const alert = await screen.findByRole("alert");
    await waitFor(() =>
      expect(alert.textContent).toBe(
        "Too many attempts. Wait a moment and try again.",
      ),
    );
    expect(screen.queryByLabelText("Code")).toBeNull();
  });

  it("shows a generic error when the request fails", async () => {
    sendVerificationOtp.mockRejectedValue(new Error("offline"));
    const { user, email, askForCode } = setup();

    await user.type(email(), "ada@example.com");
    await askForCode();

    const alert = await screen.findByRole("alert");
    await waitFor(() =>
      expect(alert.textContent).toBe("Something went wrong. Please try again."),
    );
  });

  it("marks the button when an emailed code was the last sign-in method", () => {
    lastUsed.value = "email-otp";
    setup();

    expect(
      screen.getByRole("button", {
        name: "Email me a code",
        description: "Last used",
      }),
    ).toBeTruthy();
  });
});

describe("EmailOtpForm, code step", () => {
  it("has a one-time-code field with a numeric keyboard", async () => {
    const { code } = await openCodeStep();

    expect(code().getAttribute("autocomplete")).toBe("one-time-code");
    expect(code().getAttribute("inputmode")).toBe("numeric");
    expect(code()).toHaveProperty("type", "text");
  });

  it("checks the code before sending it", async () => {
    const { user, code, signIn } = await openCodeStep();

    await user.type(code(), "12345");
    await signIn();

    expect(signInEmailOtp).not.toHaveBeenCalled();
    expect(code().getAttribute("aria-invalid")).toBe("true");
    expect(
      screen.getByText("Enter the 6-digit code from the email."),
    ).toBeTruthy();
    expect(document.activeElement).toBe(code());
  });

  it("signs in with the code, spaces removed, and goes to the callback", async () => {
    window.history.replaceState({}, "", "/sign-in?callbackURL=%2Fsettings");
    signInEmailOtp.mockResolvedValue({ data: { token: "t" }, error: null });
    const { user, code, signIn } = await openCodeStep();

    await user.type(code(), "123 456");
    await signIn();

    expect(signInEmailOtp).toHaveBeenCalledWith({
      email: "ada@example.com",
      otp: "123456",
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings"));
  });

  it("never sends the user to another site", async () => {
    window.history.replaceState(
      {},
      "",
      "/sign-in?callbackURL=https%3A%2F%2Fevil.example",
    );
    signInEmailOtp.mockResolvedValue({ data: { token: "t" }, error: null });
    const { user, code, signIn } = await openCodeStep();

    await user.type(code(), "123456");
    await signIn();

    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
  });

  it.each([
    [
      "INVALID_OTP",
      400,
      "That code is not right. Check the email and try again.",
    ],
    ["OTP_EXPIRED", 400, "That code has expired. Ask for a new one."],
    ["TOO_MANY_ATTEMPTS", 403, "Too many wrong codes. Ask for a new one."],
  ])("explains %s", async (errorCode, status, message) => {
    signInEmailOtp.mockResolvedValue({
      data: null,
      error: { status, code: errorCode, message: "Raw server text" },
    });
    const { user, code, signIn } = await openCodeStep();

    await user.type(code(), "123456");
    await signIn();

    const alert = screen.getByRole("alert");
    await waitFor(() => expect(alert.textContent).toBe(message));
    expect(alert.textContent).not.toContain("Raw server text");
    expect(push).not.toHaveBeenCalled();
  });

  it("clears a code that can no longer work, and keeps one that can be retyped", async () => {
    signInEmailOtp.mockResolvedValueOnce({
      data: null,
      error: { status: 400, code: "INVALID_OTP" },
    });
    const { user, code, signIn } = await openCodeStep();
    await user.type(code(), "123456");
    await signIn();
    await screen.findByText(/That code is not right/);
    expect(code()).toHaveProperty("value", "123456");

    signInEmailOtp.mockResolvedValueOnce({
      data: null,
      error: { status: 400, code: "OTP_EXPIRED" },
    });
    await signIn();

    await screen.findByText(/That code has expired/);
    expect(code()).toHaveProperty("value", "");
  });

  it("sends a new code to the same address", async () => {
    const { user } = await openCodeStep();

    await user.click(screen.getByRole("button", { name: "Send a new code" }));

    await waitFor(() => expect(sendVerificationOtp).toHaveBeenCalledTimes(2));
    expect(sendVerificationOtp).toHaveBeenLastCalledWith({
      email: "ada@example.com",
      type: "sign-in",
    });
    expect((await screen.findByRole("status")).textContent).toContain(
      "A new code is on its way",
    );
  });

  it("goes back to the email step for another address", async () => {
    const { user } = await openCodeStep();

    await user.click(
      screen.getByRole("button", { name: "Use a different email" }),
    );

    expect(
      screen.getByRole("form", { name: "Sign in with a code" }),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Code")).toBeNull();
  });

  it("disables the buttons while signing in", async () => {
    signInEmailOtp.mockReturnValue(new Promise(() => {}));
    const { user, code, signIn } = await openCodeStep();

    await user.type(code(), "123456");
    await signIn();

    const busy = screen.getByRole("button", { name: "Signing in…" });
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(busy).toHaveProperty("disabled", true);
    expect(
      screen.getByRole("button", { name: "Send a new code" }),
    ).toHaveProperty("disabled", true);
    expect(
      screen.getByRole("button", { name: "Use a different email" }),
    ).toHaveProperty("disabled", true);
  });
});
