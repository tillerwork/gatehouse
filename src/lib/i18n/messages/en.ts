/**
 * English text for the auth pages (sign-in, sign-up, password reset, email
 * verification and the two-factor step) and the messages their forms show.
 * English is the default and the reference: every other language has
 * exactly these keys (`messages.test.ts` fails otherwise).
 *
 * `{name}` is a placeholder filled in by `t(key, { name })`; translations
 * keep the same placeholders. Emails are not here: they stay in English.
 *
 * Keys under `serverError.` are Better Auth error codes. English shows
 * Better Auth's own message for them when it has one (see
 * `authErrorMessage`); these entries are the fallback and the reference for
 * translations.
 */
export const en = {
  "language.label": "Language",

  "common.email": "Email",
  "common.password": "Password",
  "common.signIn": "Sign in",
  "common.signingIn": "Signing in…",
  "common.sending": "Sending…",
  "common.or": "or",
  "common.checkInbox": "Check your inbox",
  "common.passwordHint": "At least {min} characters.",

  "validation.emailRequired": "Enter your email address.",
  "validation.emailInvalid":
    "Enter a valid email address, like name@example.com.",
  "validation.identifierRequired": "Enter your email or username.",
  "validation.passwordRequired": "Enter your password.",
  "validation.newPasswordRequired": "Enter a password.",
  "validation.tooShort": "Use at least {min} characters.",
  "validation.tooLong": "Use at most {max} characters.",
  "validation.nameRequired": "Enter your name.",
  "validation.confirmPasswordRequired": "Enter your password again.",
  "validation.confirmNewPasswordRequired": "Enter your new password again.",
  "validation.passwordsMismatch": "Passwords do not match.",

  "error.generic": "Something went wrong. Please try again.",
  "error.tooManyAttempts": "Too many attempts. Wait a moment and try again.",
  "error.emailNotVerified":
    "Verify your email address before signing in. Check your inbox for the link.",
  "error.invalidCredentials": "Invalid email, username or password",
  "error.banned":
    "This account is suspended, so it cannot sign in. Contact support if you think this is a mistake.",

  "serverError.USER_ALREADY_EXISTS": "User already exists.",
  "serverError.USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
    "User already exists. Use another email.",
  "serverError.FAILED_TO_CREATE_USER": "Failed to create user",
  "serverError.INVALID_EMAIL": "Invalid email",
  "serverError.PASSWORD_TOO_SHORT": "Password too short",
  "serverError.PASSWORD_TOO_LONG": "Password too long",
  "serverError.PASSWORD_COMPROMISED":
    "This password has appeared in a known data breach, so it is easy to guess. Choose a different password.",
  "serverError.INVALID_TOKEN": "Invalid token",
  "serverError.BANNED_USER": "You have been banned from this application",

  "signIn.title": "Sign in",
  "signIn.subtitle": "Welcome back. Sign in to your account.",
  "signIn.noAccount": "No account yet?",
  "signIn.createAccount": "Create one",
  "signIn.identifierLabel": "Email or username",
  "signIn.forgotPassword": "Forgot your password?",
  "signIn.noVerificationEmail": "No email?",
  "signIn.resendVerification": "Send a new verification link",
  "signIn.addingAccount":
    "You're adding another account. You stay signed in to the accounts you already use here.",
  "signIn.lastUsed": "Last used",

  "social.continueWith": "Continue with {provider}",
  "social.redirecting": "Redirecting to {provider}…",
  "social.cancelled": "Sign-in was cancelled.",
  "social.failed":
    "We couldn't sign you in with that account. Please try again.",

  "passkey.signIn": "Sign in with a passkey",
  "passkey.waiting": "Waiting for your passkey…",
  "passkey.cancelled": "Passkey sign-in was cancelled.",
  "passkey.nameRule": "Give the passkey a name of 1 to {max} characters.",
  "passkeyError.SESSION_NOT_FRESH":
    "For your security, sign out and sign in again before adding a passkey.",
  "passkeyError.PREVIOUSLY_REGISTERED":
    "This passkey is already on your account.",
  "passkeyError.FAILED_TO_VERIFY_REGISTRATION":
    "The passkey could not be added. Make sure your device asks for your fingerprint, face or PIN, then try again.",
  "passkeyError.PASSKEY_NOT_FOUND":
    "That passkey is not on any account here. Sign in another way, then add it in your security settings.",
  "passkeyError.AUTHENTICATION_FAILED":
    "That passkey did not work. Try again, or sign in another way.",
  "passkeyError.CHALLENGE_NOT_FOUND": "That took too long. Try again.",

  "magicLink.heading": "Sign in without a password",
  "magicLink.hint": "We'll email you a link that signs you in.",
  "magicLink.submit": "Email me a sign-in link",
  "magicLink.sent":
    "If {email} has an account, a sign-in link is on its way. It works once, for {minutes} minutes. Accounts with two-factor authentication sign in with their password instead.",
  "magicLinkError.twoFactorRequired":
    "This account uses two-factor authentication, so sign-in links are turned off for it. Sign in with your password and code.",
  "magicLinkError.invalidToken":
    "That sign-in link has expired or was already used. Ask for a new one.",
  "magicLinkError.failed":
    "That sign-in link did not work. Ask for a new one, or sign in another way.",

  "emailOtp.heading": "Sign in with a code",
  "emailOtp.emailHint": "We'll email you a {length}-digit code to enter here.",
  "emailOtp.submit": "Email me a code",
  "emailOtp.codeHeading": "Enter your code",
  "emailOtp.resent": "A new code is on its way",
  "emailOtp.sent":
    "If {email} has an account, a {length}-digit code is on its way. It works once, for {minutes} minutes. Accounts with two-factor authentication sign in with their password instead.",
  "emailOtp.codeLabel": "Code",
  "emailOtp.resend": "Send a new code",
  "emailOtp.changeEmail": "Use a different email",
  "emailOtp.invalidFormat": "Enter the {length}-digit code from the email.",
  "emailOtpError.INVALID_OTP":
    "That code is not right. Check the email and try again.",
  "emailOtpError.OTP_EXPIRED": "That code has expired. Ask for a new one.",
  "emailOtpError.TOO_MANY_ATTEMPTS": "Too many wrong codes. Ask for a new one.",
  "emailOtpError.TWO_FACTOR_REQUIRED":
    "This account uses two-factor authentication, so sign-in codes are turned off for it. Sign in with your password and code.",

  "signUp.title": "Create an account",
  "signUp.subtitle": "Sign up with your name, email and a password.",
  "signUp.haveAccount": "Already have an account?",
  "signUp.nameLabel": "Name",
  "signUp.confirmPasswordLabel": "Confirm password",
  "signUp.submit": "Create account",
  "signUp.pending": "Creating account…",

  "forgotPassword.pageTitle": "Forgot password",
  "forgotPassword.title": "Forgot your password?",
  "forgotPassword.subtitle":
    "Enter your email and we will send you a link to choose a new one.",
  "forgotPassword.remembered": "Remembered it?",
  "forgotPassword.submit": "Send reset link",
  "forgotPassword.sent":
    "If that address has an account, a reset link is on its way. It works once, for one hour.",

  "resetPassword.pageTitle": "Reset password",
  "resetPassword.title": "Choose a new password",
  "resetPassword.subtitle":
    "Setting a new password signs you out on every device.",
  "resetPassword.invalidTitle": "This link is not valid",
  "resetPassword.invalidBody":
    "Reset links work once, for one hour. The link may have expired, been used already or been copied incompletely.",
  "resetPassword.askForNewLink": "Ask for a new link",
  "resetPassword.newPasswordLabel": "New password",
  "resetPassword.confirmPasswordLabel": "Confirm new password",
  "resetPassword.submit": "Set new password",
  "resetPassword.pending": "Saving…",
  "resetPassword.done":
    "Your password has been changed and you have been signed out on every device. Sign in with your new password.",
  "resetPassword.linkExpired":
    "This reset link has expired or was already used.",

  "verifyEmail.pageTitle": "Verify your email",
  "verifyEmail.pendingTitle": "Check your inbox",
  "verifyEmail.pendingBody":
    "We sent a verification link to your email address. Open it to finish creating your account, then sign in.",
  "verifyEmail.verifiedTitle": "Email verified",
  "verifyEmail.verifiedBody":
    "Your email address is confirmed. You can sign in now.",
  "verifyEmail.expiredTitle": "This link has expired",
  "verifyEmail.expiredBody":
    "Verification links work for one hour. Enter your email to get a new one.",
  "verifyEmail.invalidTitle": "This link is not valid",
  "verifyEmail.invalidBody":
    "The link may be incomplete or already replaced by a newer one. Enter your email to get a new one.",
  "verifyEmail.noEmail":
    "Didn't get it? Check your spam folder, or send a new link.",
  "verifyEmail.alreadyVerified": "Already verified?",
  "verifyEmail.resendSubmit": "Send a new link",
  "verifyEmail.resendSent":
    "If that address has an account waiting for verification, a new link is on its way. It works for one hour.",

  "twoFactor.title": "Two-factor authentication",
  "twoFactor.subtitle":
    "Enter the code from your authenticator app to finish signing in.",
  "twoFactor.backToSignIn": "Back to sign in",
  "twoFactor.codeLabel": "Authentication code",
  "twoFactor.codeHint": "The {digits}-digit code from your authenticator app.",
  "twoFactor.backupCodeLabel": "Backup code",
  "twoFactor.backupCodeHint":
    "One of the codes you saved when you turned on two-factor authentication. Each works once.",
  "twoFactor.submit": "Verify",
  "twoFactor.pending": "Checking…",
  "twoFactor.noAppAccess": "No access to your app?",
  "twoFactor.useBackupCode": "Use a backup code",
  "twoFactor.useApp": "Use your authenticator app",
  "twoFactor.codeRequired": "Enter the code from your authenticator app.",
  "twoFactor.codeFormat":
    "Enter the {digits}-digit code from your authenticator app.",
  "twoFactor.backupCodeRequired": "Enter one of your backup codes.",
  "twoFactorError.INVALID_CODE":
    "That code is not right. Check your app and try again.",
  "twoFactorError.INVALID_BACKUP_CODE":
    "That backup code is not right, or it has already been used.",
  "twoFactorError.INVALID_TWO_FACTOR_COOKIE":
    "Your sign-in has expired. Sign in again with your email and password.",
  "twoFactorError.TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
    "Too many wrong codes. Sign in again with your email and password.",
  "twoFactorError.ACCOUNT_TEMPORARILY_LOCKED":
    "Too many wrong codes. Your account is locked for a few minutes; try again later.",
  "twoFactorError.INVALID_PASSWORD": "That password is not right.",
  "twoFactorError.SESSION_NOT_FRESH":
    "For your security, sign out and sign in again before changing this.",
  "twoFactorError.TOTP_ALREADY_ENABLED":
    "Two-factor authentication is already on.",
} as const;

export type MessageKey = keyof typeof en;

/** A full set of messages: one string for every English key. */
export type Messages = Record<MessageKey, string>;
