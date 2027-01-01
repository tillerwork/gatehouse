// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/i18n-provider";
import { SignInForm } from "./sign-in-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const signInEmail = vi.fn();
const signInUsername = vi.fn();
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
  render(
    <I18nProvider locale="es">
      <SignInForm />
    </I18nProvider>,
  );
  return {
    user,
    identifier: screen.getByLabelText("Correo electrónico o nombre de usuario"),
    password: screen.getByLabelText("Contraseña"),
    submit: screen.getByRole("button", { name: "Iniciar sesión" }),
  };
}

describe("SignInForm in Spanish", () => {
  it("renders its labels, link and button in Spanish", () => {
    const { identifier, password } = setup();

    expect(identifier.getAttribute("autocomplete")).toBe("username");
    expect(password.getAttribute("autocomplete")).toBe("current-password");
    expect(
      screen
        .getByRole("link", { name: "¿Olvidaste tu contraseña?" })
        .getAttribute("href"),
    ).toBe("/forgot-password");
    expect(screen.queryByText(/Sign in|Password|Email/)).toBeNull();
  });

  it("shows field errors in Spanish", async () => {
    const { user, identifier, submit } = setup();

    await user.click(submit);

    expect(
      screen.getByText("Escribe tu correo electrónico o tu nombre de usuario."),
    ).toBeTruthy();
    expect(screen.getByText("Escribe tu contraseña.")).toBeTruthy();
    expect(document.activeElement).toBe(identifier);
    expect(signInEmail).not.toHaveBeenCalled();
  });

  it("rejects a malformed email in Spanish", async () => {
    const { user, identifier, password, submit } = setup();

    await user.type(identifier, "not-an@email");
    await user.type(password, "whatever");
    await user.click(submit);

    expect(
      screen.getByText(
        "Escribe un correo electrónico válido, como nombre@ejemplo.com.",
      ),
    ).toBeTruthy();
  });

  it("shows the one wrong-credentials message in Spanish", async () => {
    signInUsername.mockResolvedValue({
      data: null,
      error: {
        status: 401,
        code: "INVALID_USERNAME_OR_PASSWORD",
        message: "Invalid username or password",
      },
    });
    const { user, identifier, password, submit } = setup();

    await user.type(identifier, "ada");
    await user.type(password, "wrong password");
    await user.click(submit);

    const alert = await screen.findByText(
      "Correo electrónico, nombre de usuario o contraseña incorrectos",
    );
    expect(document.activeElement).toBe(alert);
  });

  it("never shows Better Auth's English text on the Spanish page", async () => {
    signInEmail.mockResolvedValue({
      data: null,
      error: { status: 400, code: "SOMETHING_NEW", message: "Some new error" },
    });
    const { user, identifier, password, submit } = setup();

    await user.type(identifier, "ada@example.com");
    await user.type(password, "correct horse battery");
    await user.click(submit);

    expect(
      await screen.findByText("Algo salió mal. Inténtalo de nuevo."),
    ).toBeTruthy();
    expect(screen.queryByText("Some new error")).toBeNull();
  });

  it("explains an unverified email in Spanish and links to a new link", async () => {
    signInEmail.mockResolvedValue({
      data: null,
      error: { status: 403, code: "EMAIL_NOT_VERIFIED", message: "x" },
    });
    const { user, identifier, password, submit } = setup();

    await user.type(identifier, "ada@example.com");
    await user.type(password, "correct horse battery");
    await user.click(submit);

    await waitFor(() =>
      expect(
        screen.getByText(/Verifica tu correo electrónico antes de iniciar/),
      ).toBeTruthy(),
    );
    expect(
      screen
        .getByRole("link", { name: "Enviar un nuevo enlace de verificación" })
        .getAttribute("href"),
    ).toBe("/verify-email");
  });

  it("shows the pending label and the last-used badge in Spanish", async () => {
    lastUsed.value = "email";
    signInEmail.mockReturnValue(new Promise(() => {}));
    const { user, identifier, password, submit } = setup();

    expect(screen.getByText("Último usado")).toBeTruthy();
    await user.type(identifier, "ada@example.com");
    await user.type(password, "correct horse battery");
    await user.click(submit);

    expect(submit.textContent).toBe("Iniciando sesión…");
  });
});
