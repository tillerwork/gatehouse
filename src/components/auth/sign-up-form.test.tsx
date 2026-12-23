// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { passwordPolicy } from "@/lib/password-policy";
import { SignUpForm } from "./sign-up-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

// The real client would call the network; tests drive its result instead.
const signUpEmail = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signUp: { email: (...args: unknown[]) => signUpEmail(...args) },
  },
}));

const GOOD_PASSWORD = "correct horse battery staple";

beforeEach(() => {
  window.history.replaceState({}, "", "/sign-up");
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup() {
  const user = userEvent.setup();
  render(<SignUpForm />);
  const fields = {
    name: screen.getByLabelText("Name"),
    email: screen.getByLabelText("Email"),
    password: screen.getByLabelText("Password"),
    confirmPassword: screen.getByLabelText("Confirm password"),
  };
  async function fill(values: Partial<Record<keyof typeof fields, string>>) {
    for (const [key, value] of Object.entries(values)) {
      if (value) await user.type(fields[key as keyof typeof fields], value);
    }
  }
  async function submit() {
    await user.click(screen.getByRole("button", { name: "Create account" }));
  }
  return { user, fields, fill, submit };
}

const validInput = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  password: GOOD_PASSWORD,
  confirmPassword: GOOD_PASSWORD,
};

describe("SignUpForm", () => {
  it("labels every input and sets autocomplete hints", () => {
    const { fields } = setup();

    expect(fields.name.getAttribute("autocomplete")).toBe("name");
    expect(fields.email.getAttribute("autocomplete")).toBe("email");
    expect(fields.password.getAttribute("autocomplete")).toBe("new-password");
    expect(fields.confirmPassword.getAttribute("autocomplete")).toBe(
      "new-password",
    );
  });

  it("describes the password rule next to the field", () => {
    const { fields } = setup();

    const hint = screen.getByText(
      `At least ${passwordPolicy.minLength} characters.`,
    );
    expect(fields.password.getAttribute("aria-describedby")).toBe(hint.id);
  });

  it("shows every field error inline and focuses the first", async () => {
    const { fields, submit } = setup();

    await submit();

    expect(screen.getByText("Enter your name.")).toBeTruthy();
    expect(screen.getByText("Enter your email address.")).toBeTruthy();
    expect(screen.getByText("Enter a password.")).toBeTruthy();
    expect(screen.getByText("Enter your password again.")).toBeTruthy();
    expect(document.activeElement).toBe(fields.name);
    expect(signUpEmail).not.toHaveBeenCalled();
  });

  it("rejects a short password and keeps the hint linked", async () => {
    const { fields, fill, submit } = setup();

    await fill({ ...validInput, password: "short", confirmPassword: "short" });
    await submit();

    expect(
      screen.getByText(`Use at least ${passwordPolicy.minLength} characters.`),
    ).toBeTruthy();
    expect(fields.password.getAttribute("aria-describedby")).toBe(
      "sign-up-password-hint sign-up-password-error",
    );
    expect(document.activeElement).toBe(fields.password);
    expect(signUpEmail).not.toHaveBeenCalled();
  });

  it("rejects a confirmation that does not match", async () => {
    const { fields, fill, submit } = setup();

    await fill({ ...validInput, confirmPassword: `${GOOD_PASSWORD}!` });
    await submit();

    expect(screen.getByText("Passwords do not match.")).toBeTruthy();
    expect(fields.confirmPassword.getAttribute("aria-invalid")).toBe("true");
    expect(signUpEmail).not.toHaveBeenCalled();
  });

  it("disables the submit button while the request is pending", async () => {
    let resolve!: (value: unknown) => void;
    signUpEmail.mockReturnValue(new Promise((r) => (resolve = r)));
    const { user, fill, submit } = setup();

    await fill(validInput);
    await submit();

    const busy = screen.getByRole("button", { name: "Creating account…" });
    expect(busy).toHaveProperty("disabled", true);
    await user.click(busy);
    expect(signUpEmail).toHaveBeenCalledTimes(1);

    resolve({ data: { user: {} }, error: null });
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  });

  it("shows API errors inline and re-enables the form", async () => {
    signUpEmail.mockResolvedValue({
      data: null,
      error: {
        message: "User already exists. Use another email.",
        status: 422,
      },
    });
    const { fill, submit } = setup();

    await fill(validInput);
    await submit();

    expect((await screen.findByRole("alert")).textContent).toBe(
      "User already exists. Use another email.",
    );
    expect(
      screen.getByRole("button", { name: "Create account" }),
    ).toHaveProperty("disabled", false);
    expect(push).not.toHaveBeenCalled();
  });

  it("sends trimmed name and email and goes to the verify-email page", async () => {
    signUpEmail.mockResolvedValue({
      data: { token: null, user: {} },
      error: null,
    });
    const { fill, submit } = setup();

    await fill({
      ...validInput,
      name: "  Ada Lovelace ",
      email: " ada@example.com ",
    });
    await submit();

    await waitFor(() => expect(push).toHaveBeenCalledWith("/verify-email"));
    expect(signUpEmail).toHaveBeenCalledWith({
      name: "Ada Lovelace",
      email: "ada@example.com",
      password: GOOD_PASSWORD,
    });
  });

  it("goes to the verify-email page even with a callbackURL", async () => {
    signUpEmail.mockResolvedValue({
      data: { token: null, user: {} },
      error: null,
    });

    window.history.replaceState({}, "", "/sign-up?callbackURL=%2Fsettings");
    const { fill, submit } = setup();
    await fill(validInput);
    await submit();

    await waitFor(() => expect(push).toHaveBeenCalledWith("/verify-email"));
  });

  it("with a session, redirects to a safe callbackURL and ignores an unsafe one", async () => {
    // Only reachable if email verification is ever turned off.
    signUpEmail.mockResolvedValue({
      data: { token: "session-token", user: {} },
      error: null,
    });

    window.history.replaceState({}, "", "/sign-up?callbackURL=%2Fsettings");
    const first = setup();
    await first.fill(validInput);
    await first.submit();
    await waitFor(() => expect(push).toHaveBeenLastCalledWith("/settings"));
    cleanup();

    window.history.replaceState(
      {},
      "",
      "/sign-up?callbackURL=https%3A%2F%2Fevil.example",
    );
    const second = setup();
    await second.fill(validInput);
    await second.submit();
    await waitFor(() => expect(push).toHaveBeenLastCalledWith("/dashboard"));
  });

  it("can be completed with the keyboard only", async () => {
    signUpEmail.mockResolvedValue({
      data: { token: null, user: {} },
      error: null,
    });
    const { user, fields } = setup();

    for (const [key, value] of Object.entries(validInput)) {
      await user.tab();
      expect(document.activeElement).toBe(fields[key as keyof typeof fields]);
      await user.keyboard(value);
    }
    await user.keyboard("{Enter}");

    await waitFor(() => expect(push).toHaveBeenCalledWith("/verify-email"));
  });
});
