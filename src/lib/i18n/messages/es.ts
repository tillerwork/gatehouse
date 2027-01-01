import type { Messages } from "@/lib/i18n/messages/en";

/**
 * Spanish text for the auth pages. Same keys and placeholders as `en.ts`
 * (`messages.test.ts` checks both). Written in neutral Spanish with `tú`.
 */
export const es: Messages = {
  "language.label": "Idioma",

  "common.email": "Correo electrónico",
  "common.password": "Contraseña",
  "common.signIn": "Iniciar sesión",
  "common.signingIn": "Iniciando sesión…",
  "common.sending": "Enviando…",
  "common.or": "o",
  "common.checkInbox": "Revisa tu bandeja de entrada",
  "common.passwordHint": "Al menos {min} caracteres.",

  "validation.emailRequired": "Escribe tu correo electrónico.",
  "validation.emailInvalid":
    "Escribe un correo electrónico válido, como nombre@ejemplo.com.",
  "validation.identifierRequired":
    "Escribe tu correo electrónico o tu nombre de usuario.",
  "validation.passwordRequired": "Escribe tu contraseña.",
  "validation.newPasswordRequired": "Escribe una contraseña.",
  "validation.tooShort": "Usa al menos {min} caracteres.",
  "validation.tooLong": "Usa como máximo {max} caracteres.",
  "validation.nameRequired": "Escribe tu nombre.",
  "validation.confirmPasswordRequired": "Vuelve a escribir tu contraseña.",
  "validation.confirmNewPasswordRequired":
    "Vuelve a escribir tu nueva contraseña.",
  "validation.passwordsMismatch": "Las contraseñas no coinciden.",

  "error.generic": "Algo salió mal. Inténtalo de nuevo.",
  "error.tooManyAttempts":
    "Demasiados intentos. Espera un momento e inténtalo de nuevo.",
  "error.emailNotVerified":
    "Verifica tu correo electrónico antes de iniciar sesión. Busca el enlace en tu bandeja de entrada.",
  "error.invalidCredentials":
    "Correo electrónico, nombre de usuario o contraseña incorrectos",
  "error.banned":
    "Esta cuenta está suspendida, así que no puede iniciar sesión. Contacta con soporte si crees que es un error.",

  "serverError.USER_ALREADY_EXISTS": "El usuario ya existe.",
  "serverError.USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
    "El usuario ya existe. Usa otro correo electrónico.",
  "serverError.FAILED_TO_CREATE_USER": "No se pudo crear el usuario.",
  "serverError.INVALID_EMAIL": "El correo electrónico no es válido.",
  "serverError.PASSWORD_TOO_SHORT": "La contraseña es demasiado corta.",
  "serverError.PASSWORD_TOO_LONG": "La contraseña es demasiado larga.",
  "serverError.PASSWORD_COMPROMISED":
    "Esta contraseña apareció en una filtración de datos conocida, así que es fácil de adivinar. Elige otra contraseña.",
  "serverError.INVALID_TOKEN": "El enlace no es válido.",
  "serverError.BANNED_USER":
    "Esta cuenta está suspendida, así que no puede iniciar sesión.",

  "signIn.title": "Iniciar sesión",
  "signIn.subtitle": "Hola de nuevo. Inicia sesión en tu cuenta.",
  "signIn.noAccount": "¿Aún no tienes cuenta?",
  "signIn.createAccount": "Crea una",
  "signIn.identifierLabel": "Correo electrónico o nombre de usuario",
  "signIn.forgotPassword": "¿Olvidaste tu contraseña?",
  "signIn.noVerificationEmail": "¿No te llegó el correo?",
  "signIn.resendVerification": "Enviar un nuevo enlace de verificación",
  "signIn.addingAccount":
    "Estás añadiendo otra cuenta. Sigues con la sesión iniciada en las cuentas que ya usas aquí.",
  "signIn.lastUsed": "Último usado",

  "social.continueWith": "Continuar con {provider}",
  "social.redirecting": "Redirigiendo a {provider}…",
  "social.cancelled": "Se canceló el inicio de sesión.",
  "social.failed":
    "No pudimos iniciar tu sesión con esa cuenta. Inténtalo de nuevo.",

  "passkey.signIn": "Iniciar sesión con una llave de acceso",
  "passkey.waiting": "Esperando tu llave de acceso…",
  "passkey.cancelled": "Se canceló el inicio de sesión con llave de acceso.",
  "passkey.nameRule":
    "Ponle a la llave de acceso un nombre de 1 a {max} caracteres.",
  "passkeyError.SESSION_NOT_FRESH":
    "Por tu seguridad, cierra sesión y vuelve a iniciarla antes de añadir una llave de acceso.",
  "passkeyError.PREVIOUSLY_REGISTERED":
    "Esta llave de acceso ya está en tu cuenta.",
  "passkeyError.FAILED_TO_VERIFY_REGISTRATION":
    "No se pudo añadir la llave de acceso. Asegúrate de que tu dispositivo pida tu huella, tu cara o tu PIN, y vuelve a intentarlo.",
  "passkeyError.PASSKEY_NOT_FOUND":
    "Esa llave de acceso no está en ninguna cuenta de aquí. Inicia sesión de otra forma y añádela en tus ajustes de seguridad.",
  "passkeyError.AUTHENTICATION_FAILED":
    "Esa llave de acceso no funcionó. Inténtalo de nuevo o inicia sesión de otra forma.",
  "passkeyError.CHALLENGE_NOT_FOUND": "Tardó demasiado. Inténtalo de nuevo.",

  "magicLink.heading": "Iniciar sesión sin contraseña",
  "magicLink.hint": "Te enviaremos por correo un enlace que inicia tu sesión.",
  "magicLink.submit": "Envíame un enlace de inicio de sesión",
  "magicLink.sent":
    "Si {email} tiene una cuenta, le llegará un enlace de inicio de sesión. Funciona una vez, durante {minutes} minutos. Las cuentas con autenticación en dos pasos inician sesión con su contraseña.",
  "magicLinkError.twoFactorRequired":
    "Esta cuenta usa autenticación en dos pasos, así que los enlaces de inicio de sesión están desactivados para ella. Inicia sesión con tu contraseña y tu código.",
  "magicLinkError.invalidToken":
    "Ese enlace de inicio de sesión caducó o ya se usó. Pide uno nuevo.",
  "magicLinkError.failed":
    "Ese enlace de inicio de sesión no funcionó. Pide uno nuevo o inicia sesión de otra forma.",

  "emailOtp.heading": "Iniciar sesión con un código",
  "emailOtp.emailHint":
    "Te enviaremos por correo un código de {length} dígitos para escribirlo aquí.",
  "emailOtp.submit": "Envíame un código",
  "emailOtp.codeHeading": "Escribe tu código",
  "emailOtp.resent": "Te estamos enviando un código nuevo",
  "emailOtp.sent":
    "Si {email} tiene una cuenta, le llegará un código de {length} dígitos. Funciona una vez, durante {minutes} minutos. Las cuentas con autenticación en dos pasos inician sesión con su contraseña.",
  "emailOtp.codeLabel": "Código",
  "emailOtp.resend": "Enviar un código nuevo",
  "emailOtp.changeEmail": "Usar otro correo electrónico",
  "emailOtp.invalidFormat":
    "Escribe el código de {length} dígitos que te enviamos por correo.",
  "emailOtpError.INVALID_OTP":
    "Ese código no es correcto. Revisa el correo e inténtalo de nuevo.",
  "emailOtpError.OTP_EXPIRED": "Ese código caducó. Pide uno nuevo.",
  "emailOtpError.TOO_MANY_ATTEMPTS":
    "Demasiados códigos incorrectos. Pide uno nuevo.",
  "emailOtpError.TWO_FACTOR_REQUIRED":
    "Esta cuenta usa autenticación en dos pasos, así que los códigos de inicio de sesión están desactivados para ella. Inicia sesión con tu contraseña y tu código.",

  "signUp.title": "Crear una cuenta",
  "signUp.subtitle":
    "Regístrate con tu nombre, tu correo electrónico y una contraseña.",
  "signUp.haveAccount": "¿Ya tienes una cuenta?",
  "signUp.nameLabel": "Nombre",
  "signUp.confirmPasswordLabel": "Confirmar contraseña",
  "signUp.submit": "Crear cuenta",
  "signUp.pending": "Creando la cuenta…",

  "forgotPassword.pageTitle": "Contraseña olvidada",
  "forgotPassword.title": "¿Olvidaste tu contraseña?",
  "forgotPassword.subtitle":
    "Escribe tu correo electrónico y te enviaremos un enlace para elegir una nueva.",
  "forgotPassword.remembered": "¿Ya la recordaste?",
  "forgotPassword.submit": "Enviar enlace de restablecimiento",
  "forgotPassword.sent":
    "Si esa dirección tiene una cuenta, le llegará un enlace de restablecimiento. Funciona una vez, durante una hora.",

  "resetPassword.pageTitle": "Restablecer contraseña",
  "resetPassword.title": "Elige una nueva contraseña",
  "resetPassword.subtitle":
    "Al poner una nueva contraseña se cierra tu sesión en todos los dispositivos.",
  "resetPassword.invalidTitle": "Este enlace no es válido",
  "resetPassword.invalidBody":
    "Los enlaces de restablecimiento funcionan una vez, durante una hora. Puede que el enlace haya caducado, ya se haya usado o se haya copiado incompleto.",
  "resetPassword.askForNewLink": "Pedir un enlace nuevo",
  "resetPassword.newPasswordLabel": "Nueva contraseña",
  "resetPassword.confirmPasswordLabel": "Confirmar nueva contraseña",
  "resetPassword.submit": "Guardar nueva contraseña",
  "resetPassword.pending": "Guardando…",
  "resetPassword.done":
    "Tu contraseña cambió y se cerró tu sesión en todos los dispositivos. Inicia sesión con tu nueva contraseña.",
  "resetPassword.linkExpired":
    "Este enlace de restablecimiento caducó o ya se usó.",

  "verifyEmail.pageTitle": "Verifica tu correo electrónico",
  "verifyEmail.pendingTitle": "Revisa tu bandeja de entrada",
  "verifyEmail.pendingBody":
    "Te enviamos un enlace de verificación a tu correo electrónico. Ábrelo para terminar de crear tu cuenta y luego inicia sesión.",
  "verifyEmail.verifiedTitle": "Correo electrónico verificado",
  "verifyEmail.verifiedBody":
    "Tu correo electrónico está confirmado. Ya puedes iniciar sesión.",
  "verifyEmail.expiredTitle": "Este enlace caducó",
  "verifyEmail.expiredBody":
    "Los enlaces de verificación funcionan durante una hora. Escribe tu correo electrónico para recibir uno nuevo.",
  "verifyEmail.invalidTitle": "Este enlace no es válido",
  "verifyEmail.invalidBody":
    "Puede que el enlace esté incompleto o que uno más reciente lo haya reemplazado. Escribe tu correo electrónico para recibir uno nuevo.",
  "verifyEmail.noEmail":
    "¿No te llegó? Revisa la carpeta de spam o envía un enlace nuevo.",
  "verifyEmail.alreadyVerified": "¿Ya lo verificaste?",
  "verifyEmail.resendSubmit": "Enviar un enlace nuevo",
  "verifyEmail.resendSent":
    "Si esa dirección tiene una cuenta pendiente de verificación, le llegará un enlace nuevo. Funciona durante una hora.",

  "twoFactor.title": "Autenticación en dos pasos",
  "twoFactor.subtitle":
    "Escribe el código de tu app de autenticación para terminar de iniciar sesión.",
  "twoFactor.backToSignIn": "Volver a iniciar sesión",
  "twoFactor.codeLabel": "Código de autenticación",
  "twoFactor.codeHint":
    "El código de {digits} dígitos de tu app de autenticación.",
  "twoFactor.backupCodeLabel": "Código de respaldo",
  "twoFactor.backupCodeHint":
    "Uno de los códigos que guardaste al activar la autenticación en dos pasos. Cada uno funciona una vez.",
  "twoFactor.submit": "Verificar",
  "twoFactor.pending": "Comprobando…",
  "twoFactor.noAppAccess": "¿No tienes acceso a tu app?",
  "twoFactor.useBackupCode": "Usar un código de respaldo",
  "twoFactor.useApp": "Usar tu app de autenticación",
  "twoFactor.codeRequired": "Escribe el código de tu app de autenticación.",
  "twoFactor.codeFormat":
    "Escribe el código de {digits} dígitos de tu app de autenticación.",
  "twoFactor.backupCodeRequired": "Escribe uno de tus códigos de respaldo.",
  "twoFactorError.INVALID_CODE":
    "Ese código no es correcto. Revisa tu app e inténtalo de nuevo.",
  "twoFactorError.INVALID_BACKUP_CODE":
    "Ese código de respaldo no es correcto o ya se usó.",
  "twoFactorError.INVALID_TWO_FACTOR_COOKIE":
    "Tu inicio de sesión caducó. Vuelve a iniciar sesión con tu correo electrónico y tu contraseña.",
  "twoFactorError.TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
    "Demasiados códigos incorrectos. Vuelve a iniciar sesión con tu correo electrónico y tu contraseña.",
  "twoFactorError.ACCOUNT_TEMPORARILY_LOCKED":
    "Demasiados códigos incorrectos. Tu cuenta está bloqueada unos minutos; inténtalo más tarde.",
  "twoFactorError.INVALID_PASSWORD": "Esa contraseña no es correcta.",
  "twoFactorError.SESSION_NOT_FRESH":
    "Por tu seguridad, cierra sesión y vuelve a iniciarla antes de cambiar esto.",
  "twoFactorError.TOTP_ALREADY_ENABLED":
    "La autenticación en dos pasos ya está activada.",
};
