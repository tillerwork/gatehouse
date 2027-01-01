// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/i18n-provider";
import type { Locale } from "@/lib/i18n/locales";
import SignInPage, { generateMetadata as signInMetadata } from "./sign-in/page";
import SignUpPage, { generateMetadata as signUpMetadata } from "./sign-up/page";
import ForgotPasswordPage, {
  generateMetadata as forgotPasswordMetadata,
} from "./forgot-password/page";
import ResetPasswordPage, {
  generateMetadata as resetPasswordMetadata,
} from "./reset-password/page";
import TwoFactorPage, {
  generateMetadata as twoFactorMetadata,
} from "./two-factor/page";
import VerifyEmailPage, {
  generateMetadata as verifyEmailMetadata,
} from "./verify-email/page";

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => search,
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: { getLastUsedLoginMethod: () => null },
}));
// The social buttons read env on the server; they have their own tests.
vi.mock("@/components/auth/social-sign-in", () => ({
  SocialSignIn: () => <div data-testid="social-sign-in" />,
}));

// The pages read the request's language on the server; the layout passes
// the same one to the client components through `I18nProvider`.
const requestLocale = vi.hoisted(() => ({ current: "en" as Locale }));
vi.mock("@/lib/i18n/request-locale", async () => {
  const { createTranslator } = await import("@/lib/i18n/translator");
  return {
    getRequestLocale: async () => requestLocale.current,
    getRequestTranslator: async () => createTranslator(requestLocale.current),
  };
});

/** Renders a (possibly async) page the way the auth layout does. */
async function renderPage(
  Page: () => ReactNode | Promise<ReactNode>,
  locale: Locale = "en",
) {
  requestLocale.current = locale;
  const page = await Page();
  return render(<I18nProvider locale={locale}>{page}</I18nProvider>);
}

afterEach(() => {
  cleanup();
  search = new URLSearchParams();
  requestLocale.current = "en";
});

describe("sign-in page", () => {
  it("has a heading, the form and a link to sign up", async () => {
    await renderPage(SignInPage);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Sign in",
    );
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Create one" }).getAttribute("href"),
    ).toBe("/sign-up");
    expect((await signInMetadata()).title).toBe("Sign in · Gatehouse");
  });

  it("offers a sign-in link by email", async () => {
    await renderPage(SignInPage);

    const form = screen.getByRole("form", {
      name: "Sign in without a password",
    });
    expect(
      within(form).getByRole("button", { name: "Email me a sign-in link" }),
    ).toBeTruthy();
    expect(within(form).getByLabelText("Email").id).toBe("magic-link-email");
  });

  it("offers a sign-in code by email", async () => {
    await renderPage(SignInPage);

    const form = screen.getByRole("form", { name: "Sign in with a code" });
    expect(
      within(form).getByRole("button", { name: "Email me a code" }),
    ).toBeTruthy();
    expect(within(form).getByLabelText("Email").id).toBe("email-otp-email");
  });

  it("offers a passkey sign-in when the browser supports passkeys", async () => {
    vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});
    try {
      await renderPage(SignInPage);

      expect(
        screen.getByRole("button", { name: "Sign in with a passkey" }),
      ).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("leaves the passkey button out when the browser has no passkeys", async () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    try {
      await renderPage(SignInPage);

      expect(
        screen.queryByRole("button", { name: "Sign in with a passkey" }),
      ).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("explains why a sign-in link did not work", async () => {
    search = new URLSearchParams("via=magic-link&error=INVALID_TOKEN");

    await renderPage(SignInPage);

    expect(
      screen.getByText(
        "That sign-in link has expired or was already used. Ask for a new one.",
      ),
    ).toBeTruthy();
  });

  it("links to the forgot-password page", async () => {
    await renderPage(SignInPage);

    expect(
      screen
        .getByRole("link", { name: "Forgot your password?" })
        .getAttribute("href"),
    ).toBe("/forgot-password");
  });
});

describe("two-factor page", () => {
  it("has a heading, the code field and a backup-code option", async () => {
    await renderPage(TwoFactorPage);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Two-factor authentication",
    );
    expect(screen.getByLabelText("Authentication code")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Verify" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Use a backup code" }),
    ).toBeTruthy();
    expect((await twoFactorMetadata()).title).toBe(
      "Two-factor authentication · Gatehouse",
    );
  });
});

describe("forgot-password page", () => {
  it("has a heading, the form and a link back to sign in", async () => {
    await renderPage(ForgotPasswordPage);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Forgot your password?",
    );
    expect(
      screen.getByRole("button", { name: "Send reset link" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Sign in" }).getAttribute("href"),
    ).toBe("/sign-in");
    expect((await forgotPasswordMetadata()).title).toBe(
      "Forgot password · Gatehouse",
    );
  });
});

describe("reset-password page", () => {
  it("asks for a new password when the link carries a token", async () => {
    search = new URLSearchParams("token=tok123");
    await renderPage(ResetPasswordPage);

    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe(
      "Choose a new password",
    );
    expect((await resetPasswordMetadata()).title).toBe(
      "Reset password · Gatehouse",
    );
  });

  it("never sends the token on in a Referer header", async () => {
    expect((await resetPasswordMetadata()).referrer).toBe("no-referrer");
  });
});

describe("sign-up page", () => {
  it("has a heading, the form and a link to sign in", async () => {
    await renderPage(SignUpPage);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Create an account",
    );
    const form = screen
      .getByRole("button", { name: "Create account" })
      .closest("form") as HTMLFormElement;
    expect(within(form).getAllByRole("textbox")).toHaveLength(2);
    expect(
      screen.getByRole("link", { name: "Sign in" }).getAttribute("href"),
    ).toBe("/sign-in");
    expect((await signUpMetadata()).title).toBe(
      "Create an account · Gatehouse",
    );
  });
});

describe("verify-email page", () => {
  it("tells a new user to check their inbox and offers a new link", async () => {
    await renderPage(VerifyEmailPage);

    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe(
      "Check your inbox",
    );
    expect(
      screen.getByRole("button", { name: "Send a new link" }),
    ).toBeTruthy();
    expect((await verifyEmailMetadata()).title).toBe(
      "Verify your email · Gatehouse",
    );
  });
});

describe("social sign-in", () => {
  it.each([
    ["sign in", SignInPage, "Sign in"],
    ["sign up", SignUpPage, "Create account"],
  ])(
    "the %s page shows the social buttons above the form",
    async (_name, Page, submit) => {
      await renderPage(Page);

      const social = screen.getByTestId("social-sign-in");
      const form = screen.getByRole("button", { name: submit }).closest("form");
      expect(form).toBeTruthy();
      expect(
        social.compareDocumentPosition(form!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    },
  );
});

describe("form accessibility", () => {
  it.each([
    ["sign in", SignInPage],
    ["sign up", SignUpPage],
    ["verify email", VerifyEmailPage],
    ["forgot password", ForgotPasswordPage],
    ["reset password", ResetPasswordPage],
    ["two-factor", TwoFactorPage],
  ])("every input on the %s page has a label", async (_name, Page) => {
    search = new URLSearchParams("token=tok123");
    const { container } = await renderPage(Page);
    await screen.findAllByRole("button");

    const inputs = container.querySelectorAll("input");
    expect(inputs.length).toBeGreaterThan(0);
    for (const input of inputs) {
      expect(input.labels?.length, `input ${input.name}`).toBe(1);
      expect(input.labels?.[0].textContent?.trim()).not.toBe("");
    }
  });
});

describe("in Spanish", () => {
  it("the sign-in page and its forms speak Spanish", async () => {
    vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});
    try {
      await renderPage(SignInPage, "es");
    } finally {
      vi.unstubAllGlobals();
    }

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Iniciar sesión",
    );
    expect(
      screen.getByLabelText("Correo electrónico o nombre de usuario"),
    ).toBeTruthy();
    expect(screen.getByLabelText("Contraseña")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Iniciar sesión" })).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Iniciar sesión con una llave de acceso",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("form", { name: "Iniciar sesión sin contraseña" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("form", { name: "Iniciar sesión con un código" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Crea una" }).getAttribute("href"),
    ).toBe("/sign-up");
    expect(screen.queryByText("Sign in")).toBeNull();
  });

  it("gives every auth page a Spanish title", async () => {
    requestLocale.current = "es";

    expect((await signInMetadata()).title).toBe("Iniciar sesión · Gatehouse");
    expect((await signUpMetadata()).title).toBe("Crear una cuenta · Gatehouse");
    expect((await forgotPasswordMetadata()).title).toBe(
      "Contraseña olvidada · Gatehouse",
    );
    expect((await resetPasswordMetadata()).title).toBe(
      "Restablecer contraseña · Gatehouse",
    );
    expect((await resetPasswordMetadata()).referrer).toBe("no-referrer");
    expect((await twoFactorMetadata()).title).toBe(
      "Autenticación en dos pasos · Gatehouse",
    );
    expect((await verifyEmailMetadata()).title).toBe(
      "Verifica tu correo electrónico · Gatehouse",
    );
  });

  it("shows why a sign-in link did not work in Spanish", async () => {
    search = new URLSearchParams("via=magic-link&error=INVALID_TOKEN");

    await renderPage(SignInPage, "es");

    expect(
      screen.getByText(
        "Ese enlace de inicio de sesión caducó o ya se usó. Pide uno nuevo.",
      ),
    ).toBeTruthy();
  });

  it.each([
    ["sign up", SignUpPage, "Crear una cuenta"],
    ["forgot password", ForgotPasswordPage, "¿Olvidaste tu contraseña?"],
    ["two-factor", TwoFactorPage, "Autenticación en dos pasos"],
  ])("the %s page has a Spanish heading", async (_name, Page, heading) => {
    await renderPage(Page, "es");

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(heading);
  });

  it("the verify-email and reset-password pages speak Spanish", async () => {
    await renderPage(VerifyEmailPage, "es");
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe(
      "Revisa tu bandeja de entrada",
    );
    cleanup();

    search = new URLSearchParams("token=tok123");
    await renderPage(ResetPasswordPage, "es");
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe(
      "Elige una nueva contraseña",
    );
  });
});
