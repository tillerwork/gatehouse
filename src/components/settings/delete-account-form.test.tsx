// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeleteAccountForm } from "./delete-account-form";

const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));

// The real client would call the network; tests drive its result instead.
// What Better Auth does with the request is proven in
// `src/lib/auth.delete-account.test.ts`.
const deleteUser = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: { deleteUser: (...args: unknown[]) => deleteUser(...args) },
}));

const EMAIL = "ada@example.test";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup(hasPassword: boolean) {
  const user = userEvent.setup();
  render(<DeleteAccountForm email={EMAIL} hasPassword={hasPassword} />);
  return {
    user,
    confirmation: () => screen.getByLabelText(`Type ${EMAIL} to confirm`),
    button: () =>
      screen.getByRole<HTMLButtonElement>("button", {
        name: "Delete my account",
      }),
  };
}

describe("DeleteAccountForm with a password", () => {
  it("stays off until the email is typed and the password entered", async () => {
    const { user, confirmation, button } = setup(true);
    expect(screen.getByRole("heading", { name: "Danger zone" })).toBeTruthy();
    expect(button().disabled).toBe(true);

    await user.type(confirmation(), "ada@example.tes");
    await user.type(screen.getByLabelText("Password"), "my password");
    expect(button().disabled).toBe(true);

    await user.type(confirmation(), "t");
    expect(button().disabled).toBe(false);

    await user.clear(screen.getByLabelText("Password"));
    expect(button().disabled).toBe(true);
  });

  it("accepts the email in any case", async () => {
    const { user, confirmation, button } = setup(true);

    await user.type(confirmation(), "ADA@Example.Test");
    await user.type(screen.getByLabelText("Password"), "my password");

    expect(button().disabled).toBe(false);
  });

  it("sends the password, then leaves for the home page", async () => {
    deleteUser.mockResolvedValue({ data: { success: true }, error: null });
    const { user, confirmation, button } = setup(true);

    await user.type(confirmation(), EMAIL);
    await user.type(screen.getByLabelText("Password"), "my password");
    await user.click(button());

    expect(deleteUser).toHaveBeenCalledExactlyOnceWith({
      password: "my password",
    });
    expect(replace).toHaveBeenCalledWith("/");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("shows why Better Auth refused and stays on the page", async () => {
    deleteUser.mockResolvedValue({
      data: null,
      error: { code: "INVALID_PASSWORD", status: 400 },
    });
    const { user, confirmation, button } = setup(true);

    await user.type(confirmation(), EMAIL);
    await user.type(screen.getByLabelText("Password"), "wrong");
    await user.click(button());

    expect(screen.getByRole("alert").textContent).toBe(
      "That password is not right.",
    );
    expect(replace).not.toHaveBeenCalled();
    expect(button().disabled).toBe(false);
  });

  it("shows a general message when the request fails", async () => {
    deleteUser.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user, confirmation, button } = setup(true);

    await user.type(confirmation(), EMAIL);
    await user.type(screen.getByLabelText("Password"), "my password");
    await user.click(button());

    expect(screen.getByRole("alert").textContent).toBe(
      "Something went wrong. Please try again.",
    );
    expect(replace).not.toHaveBeenCalled();
  });

  it("does not send anything while the email does not match", async () => {
    const { user, confirmation } = setup(true);

    await user.type(confirmation(), "grace@example.test");
    await user.type(screen.getByLabelText("Password"), "my password{Enter}");

    expect(deleteUser).not.toHaveBeenCalled();
  });
});

describe("DeleteAccountForm without a password", () => {
  it("asks only for the email and sends no password", async () => {
    deleteUser.mockResolvedValue({ data: { success: true }, error: null });
    const { user, confirmation, button } = setup(false);
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(
      screen.getByText(/You sign in with GitHub or Google only/),
    ).toBeTruthy();

    await user.type(confirmation(), EMAIL);
    await user.click(button());

    expect(deleteUser).toHaveBeenCalledExactlyOnceWith({});
    expect(replace).toHaveBeenCalledWith("/");
  });

  it("tells a user with an old session to sign in again", async () => {
    deleteUser.mockResolvedValue({
      data: null,
      error: { code: "SESSION_EXPIRED", status: 400 },
    });
    const { user, confirmation, button } = setup(false);

    await user.type(confirmation(), EMAIL);
    await user.click(button());

    expect(screen.getByRole("alert").textContent).toBe(
      "For your security, sign out and sign in again before deleting your account.",
    );
  });
});
