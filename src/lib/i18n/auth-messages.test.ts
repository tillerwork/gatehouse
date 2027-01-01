import { describe, expect, it } from "vitest";
import { oauthErrorMessage } from "@/components/auth/social-sign-in-buttons";
import {
  authErrorMessage,
  validateEmail,
  validateResetPassword,
  validateSignIn,
  validateSignUp,
} from "@/lib/auth-validation";
import { PASSWORD_COMPROMISED_MESSAGE } from "@/lib/breached-password";
import {
  INVALID_CODE_FORMAT_MESSAGE,
  emailOtpErrorMessage,
  validateEmailOtp,
} from "@/lib/email-otp";
import { LAST_USED_LABEL } from "@/lib/last-login-method";
import { magicLinkErrorMessage } from "@/lib/magic-link";
import { PASSKEY_NAME_MESSAGE, passkeyErrorMessage } from "@/lib/passkey";
import {
  twoFactorErrorMessage,
  validateBackupCode,
  validateTotpCode,
} from "@/lib/two-factor";
import { INVALID_CREDENTIALS_MESSAGE } from "@/lib/username";
import { en } from "./messages/en";
import { createTranslator } from "./translator";

/**
 * The message helpers the auth forms use, in Spanish. Their English output
 * is covered by each module's own tests (English is the default argument).
 */
const spanish = createTranslator("es");

describe("auth form messages in Spanish", () => {
  it("validates sign-in, sign-up and reset fields", () => {
    expect(validateEmail("", spanish)).toBe("Escribe tu correo electrónico.");
    expect(validateSignIn({ identifier: "", password: "" }, spanish)).toEqual({
      identifier: "Escribe tu correo electrónico o tu nombre de usuario.",
      password: "Escribe tu contraseña.",
    });
    expect(
      validateSignUp(
        { name: "", email: "x", password: "short", confirmPassword: "other" },
        spanish,
      ),
    ).toEqual({
      name: "Escribe tu nombre.",
      email: "Escribe un correo electrónico válido, como nombre@ejemplo.com.",
      password: "Usa al menos 12 caracteres.",
      confirmPassword: "Las contraseñas no coinciden.",
    });
    expect(
      validateResetPassword(
        { password: "x".repeat(129), confirmPassword: "" },
        spanish,
      ),
    ).toEqual({
      password: "Usa como máximo 128 caracteres.",
      confirmPassword: "Vuelve a escribir tu nueva contraseña.",
    });
  });

  it("translates auth errors by code, never showing the server's English", () => {
    expect(
      authErrorMessage({ status: 429, message: "Too many" }, spanish),
    ).toBe("Demasiados intentos. Espera un momento e inténtalo de nuevo.");
    expect(
      authErrorMessage(
        {
          status: 422,
          code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
          message: "User already exists. Use another email.",
        },
        spanish,
      ),
    ).toBe("El usuario ya existe. Usa otro correo electrónico.");
    expect(
      authErrorMessage(
        {
          status: 400,
          code: "PASSWORD_COMPROMISED",
          message: PASSWORD_COMPROMISED_MESSAGE,
        },
        spanish,
      ),
    ).toMatch(/filtración de datos/);
    expect(
      authErrorMessage(
        { status: 400, code: "NEW_CODE", message: "New" },
        spanish,
      ),
    ).toBe("Algo salió mal. Inténtalo de nuevo.");
    expect(authErrorMessage(null, spanish)).toBe(
      "Algo salió mal. Inténtalo de nuevo.",
    );
  });

  it("keeps Better Auth's message in English, with the dictionary as fallback", () => {
    expect(authErrorMessage({ code: "NEW_CODE", message: "New thing" })).toBe(
      "New thing",
    );
    expect(authErrorMessage({ code: "INVALID_EMAIL" })).toBe("Invalid email");
    expect(authErrorMessage({})).toBe(
      "Something went wrong. Please try again.",
    );
  });

  it("translates the email code, sign-in link and OAuth messages", () => {
    expect(validateEmailOtp("12", spanish)).toBe(
      "Escribe el código de 6 dígitos que te enviamos por correo.",
    );
    expect(emailOtpErrorMessage({ code: "OTP_EXPIRED" }, spanish)).toBe(
      "Ese código caducó. Pide uno nuevo.",
    );
    expect(emailOtpErrorMessage({ code: "BANNED_USER" }, spanish)).toMatch(
      /suspendida/,
    );
    expect(emailOtpErrorMessage({ code: "OTHER" }, spanish)).toBeNull();
    expect(
      magicLinkErrorMessage(
        "via=magic-link&error=TWO_FACTOR_REQUIRED",
        spanish,
      ),
    ).toMatch(/autenticación en dos pasos/);
    expect(magicLinkErrorMessage("via=magic-link&error=x", spanish)).toBe(
      "Ese enlace de inicio de sesión no funcionó. Pide uno nuevo o inicia sesión de otra forma.",
    );
    expect(oauthErrorMessage("access_denied", spanish)).toBe(
      "Se canceló el inicio de sesión.",
    );
    expect(oauthErrorMessage("<script>", spanish)).toBe(
      "No pudimos iniciar tu sesión con esa cuenta. Inténtalo de nuevo.",
    );
  });

  it("translates the two-factor and passkey messages", () => {
    expect(validateTotpCode("", spanish)).toBe(
      "Escribe el código de tu app de autenticación.",
    );
    expect(validateTotpCode("12", spanish)).toBe(
      "Escribe el código de 6 dígitos de tu app de autenticación.",
    );
    expect(validateBackupCode(" ", spanish)).toBe(
      "Escribe uno de tus códigos de respaldo.",
    );
    expect(twoFactorErrorMessage({ code: "INVALID_CODE" }, spanish)).toBe(
      "Ese código no es correcto. Revisa tu app e inténtalo de nuevo.",
    );
    expect(twoFactorErrorMessage({ code: "toString" }, spanish)).toBe(
      "Algo salió mal. Inténtalo de nuevo.",
    );
    expect(
      passkeyErrorMessage({ code: "AUTHENTICATION_FAILED" }, spanish),
    ).toMatch(/llave de acceso no funcionó/);
    expect(passkeyErrorMessage({ code: "INVALID_PASSKEY_NAME" }, spanish)).toBe(
      "Ponle a la llave de acceso un nombre de 1 a 64 caracteres.",
    );
    expect(passkeyErrorMessage({ status: 429 }, spanish)).toMatch(
      /Demasiados intentos/,
    );
    expect(passkeyErrorMessage({ code: "constructor" }, spanish)).toBe(
      "Algo salió mal. Inténtalo de nuevo.",
    );
  });

  it("keeps the exported English constants equal to the dictionary", () => {
    expect(INVALID_CREDENTIALS_MESSAGE).toBe(en["error.invalidCredentials"]);
    expect(LAST_USED_LABEL).toBe(en["signIn.lastUsed"]);
    expect(INVALID_CODE_FORMAT_MESSAGE).toBe(
      "Enter the 6-digit code from the email.",
    );
    expect(PASSKEY_NAME_MESSAGE).toBe(
      "Give the passkey a name of 1 to 64 characters.",
    );
    expect(PASSWORD_COMPROMISED_MESSAGE).toBe(
      en["serverError.PASSWORD_COMPROMISED"],
    );
  });
});
