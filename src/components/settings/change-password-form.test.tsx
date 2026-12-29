// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChangePasswordForm } from "./change-password-form";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// The real client would call the network; tests drive its result instead.
// What Better Auth does with the request is proven in
// `src/lib/auth.change-password.test.ts`.
const changePassword = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    changePassword: (...args: unknown[]) => changePassword(...args),
  },
}));

const CURRENT = "correct horse battery staple";
const NEW = "a brand new passphrase";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup() {
  const user = userEvent.setup();
  render(<ChangePasswordForm />);
  const field = (label: string) =>
    screen.getByLabelText<HTMLInputElement>(label);
  return {
    user,
    current: () => field("Current password"),
    next: () => field("New password"),
    confirm: () => field("Confirm new password"),
    signOutOthers: () => field("Sign out of all other devices"),
    submit: () =>
      user.click(screen.getByRole("button", { name: "Change password" })),
  };
}

async function fillIn(form: ReturnType<typeof setup>, current = CURRENT) {
  await form.user.type(form.current(), current);
  await form.user.type(form.next(), NEW);
  await form.user.type(form.confirm(), NEW);
}

describe("ChangePasswordForm", () => {
  it("has labelled password fields with the right autocomplete hints", () => {
    const form = setup();

    expect(form.current().type).toBe("password");
    expect(form.current().autocomplete).toBe("current-password");
    expect(form.next().autocomplete).toBe("new-password");
    expect(form.confirm().autocomplete).toBe("new-password");
    expect(form.next().getAttribute("aria-describedby")).toBe(
      "change-password-new-hint",
    );
  });

  it("signs out other devices by default", () => {
    const form = setup();

    expect(form.signOutOthers().checked).toBe(true);
  });

  it("checks the fields before calling Better Auth", async () => {
    const form = setup();

    await form.user.type(form.next(), "short");
    await form.submit();

    expect(changePassword).not.toHaveBeenCalled();
    expect(screen.getByText("Enter your current password.")).toBeTruthy();
    expect(screen.getByText("Use at least 12 characters.")).toBeTruthy();
    expect(screen.getByText("Enter your new password again.")).toBeTruthy();
    expect(form.current().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(form.current());
  });

  it("refuses a confirmation that does not match", async () => {
    const form = setup();

    await form.user.type(form.current(), CURRENT);
    await form.user.type(form.next(), NEW);
    await form.user.type(form.confirm(), `${NEW}!`);
    await form.submit();

    expect(changePassword).not.toHaveBeenCalled();
    expect(screen.getByText("Passwords do not match.")).toBeTruthy();
    expect(document.activeElement).toBe(form.confirm());
  });

  it("changes the password and signs out other devices", async () => {
    changePassword.mockResolvedValue({ data: { token: "t" }, error: null });
    const form = setup();

    await fillIn(form);
    await form.submit();

    expect(changePassword).toHaveBeenCalledExactlyOnceWith({
      currentPassword: CURRENT,
      newPassword: NEW,
      revokeOtherSessions: true,
    });
    expect(screen.getByRole("status").textContent).toMatch(
      /signed out on every other device/,
    );
    // The fields are cleared, and the server-rendered page reloads.
    expect(form.current().value).toBe("");
    expect(form.next().value).toBe("");
    expect(form.confirm().value).toBe("");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("keeps other devices signed in when the box is unchecked", async () => {
    changePassword.mockResolvedValue({ data: { token: null }, error: null });
    const form = setup();

    await fillIn(form);
    await form.user.click(form.signOutOthers());
    await form.submit();

    expect(changePassword).toHaveBeenCalledExactlyOnceWith({
      currentPassword: CURRENT,
      newPassword: NEW,
      revokeOtherSessions: false,
    });
    expect(screen.getByRole("status").textContent).toBe(
      "Your password has been changed.",
    );
  });

  it("explains a wrong current password and keeps what was typed", async () => {
    changePassword.mockResolvedValue({
      data: null,
      error: { status: 400, code: "INVALID_PASSWORD", message: "Invalid" },
    });
    const form = setup();

    await fillIn(form, "not my password");
    await form.submit();

    expect(screen.getByRole("alert").textContent).toBe(
      "Your current password is not right.",
    );
    expect(form.next().value).toBe(NEW);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("says to wait when rate limited", async () => {
    changePassword.mockResolvedValue({
      data: null,
      error: { status: 429, message: "Too many requests" },
    });
    const form = setup();

    await fillIn(form);
    await form.submit();

    expect(screen.getByRole("alert").textContent).toBe(
      "Too many attempts. Wait a moment and try again.",
    );
  });

  it("shows a generic error when the request fails", async () => {
    changePassword.mockRejectedValue(new Error("network down"));
    const form = setup();

    await fillIn(form);
    await form.submit();

    expect(screen.getByRole("alert").textContent).toBe(
      "Something went wrong. Please try again.",
    );
    expect(
      screen.getByRole<HTMLButtonElement>("button", {
        name: "Change password",
      }).disabled,
    ).toBe(false);
  });
});
