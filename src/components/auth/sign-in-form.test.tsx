// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignInForm } from "./sign-in-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

// The real client would call the network; tests drive its result instead.
const signInEmail = vi.fn();
const signInUsername = vi.fn();
// The cookie value `authClient.getLastUsedLoginMethod()` returns.
const lastUsed = vi.hoisted(() => ({ value: null as string | null }));
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signIn: {
      email: (...args: unknown[]) => signInEmail(...args),
      username: (...args: unknown[]) => signInUsername(...args),
    },
    getLastUsedLoginMethod: () => lastUsed.value,
  },
}));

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
  render(<SignInForm />);
  return {
    user,
    email: screen.getByLabelText("Email or username"),
    password: screen.getByLabelText("Password"),
    submit: screen.getByRole("button", { name: "Sign in" }),
  };
}

describe("SignInForm", () => {
  it("labels every input and sets autocomplete hints", () => {
    const { email, password } = setup();

    expect(email).toHaveProperty("type", "text");
    expect(email.getAttribute("autocomplete")).toBe("username");
    expect(email.getAttribute("autocapitalize")).toBe("none");
    expect(password).toHaveProperty("type", "password");
    expect(password.getAttribute("autocomplete")).toBe("current-password");
  });

  it("shows field errors inline, focuses the first one and does not submit", async () => {
    const { user, email, submit } = setup();

    await user.click(submit);

    expect(screen.getByText("Enter your email or username.")).toBeTruthy();
    expect(screen.getByText("Enter your password.")).toBeTruthy();
    expect(email.getAttribute("aria-invalid")).toBe("true");
    expect(email.getAttribute("aria-describedby")).toBe(
      "sign-in-identifier-error",
    );
    expect(document.activeElement).toBe(email);
    expect(signInEmail).not.toHaveBeenCalled();
  });

  it("rejects a malformed email before calling the server", async () => {
    const { user, email, password, submit } = setup();

    await user.type(email, "not-an@email");
    await user.type(password, "whatever");
    await user.click(submit);

    expect(screen.getByText(/valid email address/)).toBeTruthy();
    expect(signInEmail).not.toHaveBeenCalled();
    expect(signInUsername).not.toHaveBeenCalled();
  });

  it("disables the submit button while the request is pending", async () => {
    let resolve!: (value: unknown) => void;
    signInEmail.mockReturnValue(new Promise((r) => (resolve = r)));
    const { user, email, password, submit } = setup();

    await user.type(email, "person@example.com");
    await user.type(password, "secret password");
    await user.click(submit);

    const busy = screen.getByRole("button", { name: "Signing in…" });
    expect(busy).toHaveProperty("disabled", true);
    await user.click(busy);
    expect(signInEmail).toHaveBeenCalledTimes(1);

    resolve({ data: null, error: { message: "Invalid email or password" } });
    await screen.findByText("Invalid email or password");
  });

  it("shows API errors inline in an alert and re-enables the form", async () => {
    signInEmail.mockResolvedValue({
      data: null,
      error: { message: "Invalid email or password", status: 401 },
    });
    const { user, email, password } = setup();

    await user.type(email, "person@example.com");
    await user.type(password, "wrong password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Invalid email or password");
    expect(screen.getByRole("button", { name: "Sign in" })).toHaveProperty(
      "disabled",
      false,
    );
    expect(push).not.toHaveBeenCalled();
  });

  it("explains an unverified email and links to a new verification link", async () => {
    signInEmail.mockResolvedValue({
      data: null,
      error: {
        message: "Email not verified",
        status: 403,
        code: "EMAIL_NOT_VERIFIED",
      },
    });
    const { user, email, password, submit } = setup();

    await user.type(email, "person@example.com");
    await user.type(password, "secret password");
    await user.click(submit);

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Verify your email address before signing in. Check your inbox for the link.",
    );
    expect(
      screen
        .getByRole("link", { name: "Send a new verification link" })
        .getAttribute("href"),
    ).toBe("/verify-email");
    expect(push).not.toHaveBeenCalled();
  });

  it("shows no verification link for other errors", async () => {
    signInEmail.mockResolvedValue({
      data: null,
      error: { message: "Invalid email or password", status: 401 },
    });
    const { user, email, password, submit } = setup();

    await user.type(email, "person@example.com");
    await user.type(password, "wrong password");
    await user.click(submit);

    await screen.findByText("Invalid email or password");
    expect(
      screen.queryByRole("link", { name: "Send a new verification link" }),
    ).toBeNull();
  });

  it("shows a generic error when the request throws", async () => {
    signInEmail.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user, email, password, submit } = setup();

    await user.type(email, "person@example.com");
    await user.type(password, "secret password");
    await user.click(submit);

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Something went wrong. Please try again.",
    );
  });

  it("sends the trimmed email and redirects to the dashboard on success", async () => {
    signInEmail.mockResolvedValue({ data: { user: {} }, error: null });
    const { user, email, password, submit } = setup();

    await user.type(email, "  person@example.com ");
    await user.type(password, " secret password ");
    await user.click(submit);

    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
    expect(signInEmail).toHaveBeenCalledWith({
      email: "person@example.com",
      password: " secret password ",
    });
  });

  it("redirects to a safe relative callbackURL", async () => {
    window.history.replaceState(
      {},
      "",
      "/sign-in?callbackURL=%2Fsettings%3Ftab%3D2",
    );
    signInEmail.mockResolvedValue({ data: { user: {} }, error: null });
    const { user, email, password, submit } = setup();

    await user.type(email, "person@example.com");
    await user.type(password, "secret password");
    await user.click(submit);

    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings?tab=2"));
  });

  it.each([
    "https://evil.example/phish",
    "//evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
  ])("ignores an unsafe callbackURL %j (open redirect)", async (target) => {
    window.history.replaceState(
      {},
      "",
      `/sign-in?callbackURL=${encodeURIComponent(target)}`,
    );
    signInEmail.mockResolvedValue({ data: { user: {} }, error: null });
    const { user, email, password, submit } = setup();

    await user.type(email, "person@example.com");
    await user.type(password, "secret password");
    await user.click(submit);

    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
  });

  it("can be filled in and submitted with the keyboard only", async () => {
    signInEmail.mockResolvedValue({ data: { user: {} }, error: null });
    const { user, email, password } = setup();

    await user.tab();
    expect(document.activeElement).toBe(email);
    await user.keyboard("person@example.com");
    await user.tab();
    expect(document.activeElement).toBe(password);
    await user.keyboard("secret password{Enter}");

    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
  });

  it("sends a user with 2FA on to the code step, keeping the callbackURL", async () => {
    window.history.replaceState({}, "", "/sign-in?callbackURL=%2Fsettings");
    signInEmail.mockResolvedValue({
      data: { twoFactorRedirect: true, twoFactorMethods: ["totp"] },
      error: null,
    });
    const { user, email, password, submit } = setup();

    await user.type(email, "person@example.com");
    await user.type(password, "secret password");
    await user.click(submit);

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/two-factor?callbackURL=%2Fsettings"),
    );
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("does not carry an unsafe callbackURL into the code step", async () => {
    window.history.replaceState(
      {},
      "",
      "/sign-in?callbackURL=https%3A%2F%2Fevil.example",
    );
    signInEmail.mockResolvedValue({
      data: { twoFactorRedirect: true, twoFactorMethods: ["totp"] },
      error: null,
    });
    const { user, email, password, submit } = setup();

    await user.type(email, "person@example.com");
    await user.type(password, "secret password");
    await user.click(submit);

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/two-factor?callbackURL=%2Fdashboard"),
    );
  });

  it("signs in with a username when the field has no @", async () => {
    signInUsername.mockResolvedValue({ data: { user: {} }, error: null });
    const { user, email, password, submit } = setup();

    await user.type(email, "  Ada_L ");
    await user.type(password, "secret password");
    await user.click(submit);

    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
    expect(signInUsername).toHaveBeenCalledWith({
      username: "Ada_L",
      password: "secret password",
    });
    expect(signInEmail).not.toHaveBeenCalled();
  });

  it.each([
    ["an email", "person@example.com", "INVALID_EMAIL_OR_PASSWORD"],
    ["a username", "ada_l", "INVALID_USERNAME_OR_PASSWORD"],
  ])(
    "shows the same message for a wrong password with %s",
    async (_kind, identifier, code) => {
      const error = { message: "Invalid credentials", status: 401, code };
      signInEmail.mockResolvedValue({ data: null, error });
      signInUsername.mockResolvedValue({ data: null, error });
      const { user, email, password, submit } = setup();

      await user.type(email, identifier);
      await user.type(password, "wrong password");
      await user.click(submit);

      expect((await screen.findByRole("alert")).textContent).toBe(
        "Invalid email, username or password",
      );
      expect(push).not.toHaveBeenCalled();
    },
  );

  it("sends a username user with 2FA on to the code step", async () => {
    window.history.replaceState({}, "", "/sign-in?callbackURL=%2Fsettings");
    signInUsername.mockResolvedValue({
      data: { twoFactorRedirect: true, twoFactorMethods: ["totp"] },
      error: null,
    });
    const { user, email, password, submit } = setup();

    await user.type(email, "ada_l");
    await user.type(password, "secret password");
    await user.click(submit);

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/two-factor?callbackURL=%2Fsettings"),
    );
  });
});

describe("SignInForm last used label", () => {
  it.each(["email", "username"])(
    "marks the sign-in button after a %s sign-in",
    (method) => {
      lastUsed.value = method;
      render(<SignInForm />);

      expect(
        screen.getByRole("button", {
          name: "Sign in",
          description: "Last used",
        }),
      ).toBeTruthy();
    },
  );

  it.each([null, "github", "magic-link", "e-mail"])(
    "shows no label for %j",
    (value) => {
      lastUsed.value = value;
      render(<SignInForm />);

      expect(
        screen
          .getByRole("button", { name: "Sign in" })
          .getAttribute("aria-describedby"),
      ).toBeNull();
      expect(screen.queryByText("Last used")).toBeNull();
    },
  );
});

describe("SignInForm while adding another account", () => {
  it("keeps add-account mode for the two-factor step", async () => {
    window.history.replaceState({}, "", "/sign-in?addAccount=1");
    signInEmail.mockResolvedValue({
      data: { twoFactorRedirect: true, twoFactorMethods: ["totp"] },
      error: null,
    });
    const { user, email, password, submit } = setup();

    await user.type(email, "person@example.com");
    await user.type(password, "secret password");
    await user.click(submit);

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(
        "/two-factor?callbackURL=%2Fdashboard&addAccount=1",
      ),
    );
  });

  it("goes to the dashboard after a sign-in without two-factor", async () => {
    window.history.replaceState({}, "", "/sign-in?addAccount=1");
    signInEmail.mockResolvedValue({ data: { user: {} }, error: null });
    const { user, email, password, submit } = setup();

    await user.type(email, "person@example.com");
    await user.type(password, "secret password");
    await user.click(submit);

    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
  });
});
