"use client";

import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  FormError,
  FormField,
  submitButtonClass,
} from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-validation";
import { siteConfig } from "@/lib/site";
import {
  TOTP_DIGITS,
  formatTotpSecret,
  normalizeTotpCode,
  totpSecretFromURI,
  twoFactorErrorMessage,
  validateTotpCode,
} from "@/lib/two-factor";

const buttonClass =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900";

type ClientError = { message?: string | null; status?: number; code?: string };
type ClientResult<T> = { data: T | null; error: ClientError | null };

/**
 * What the panel shows:
 * - `idle`: the current state with its buttons
 * - `enable` / `regenerate` / `disable`: asks for the password first
 * - `setup`: QR code, secret, backup codes and the code check that turns
 *   2FA on
 * - `codes`: freshly generated backup codes, shown this once
 */
type View =
  | { view: "idle" }
  | { view: "enable" | "regenerate" | "disable" }
  | { view: "setup"; totpURI: string; backupCodes: string[] }
  | { view: "codes"; backupCodes: string[] };

/** Runs an auth client call and turns a thrown network error into `error`. */
async function call<T>(
  request: () => Promise<ClientResult<T>>,
): Promise<ClientResult<T>> {
  try {
    return await request();
  } catch {
    return { data: null, error: { message: authErrorMessage(null) } };
  }
}

/**
 * Turns two-factor authentication on and off and regenerates backup codes.
 * Every change asks for the password again; Better Auth checks it, and
 * turning 2FA off also needs a recent sign-in. Backup codes are only ever
 * shown right after they are made: Better Auth stores them encrypted and
 * this page has no way to show them again.
 *
 * `hasPassword` is false for users who only sign in with GitHub or Google.
 * They cannot turn 2FA on (it guards the password sign-in, and Better Auth
 * asks for the password to change it), so they are told how to add one.
 */
export function TwoFactorSettings({
  enabled: initiallyEnabled,
  hasPassword,
}: {
  enabled: boolean;
  hasPassword: boolean;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initiallyEnabled);
  const [state, setState] = useState<View>({ view: "idle" });
  const [notice, setNotice] = useState<string | null>(null);

  function show(next: View) {
    setNotice(null);
    setState(next);
  }

  function finish(message: string, nowEnabled: boolean) {
    setEnabled(nowEnabled);
    setState({ view: "idle" });
    setNotice(message);
    // The server-rendered parts of the page read `twoFactorEnabled` again.
    router.refresh();
  }

  if (state.view === "enable") {
    return (
      <PasswordStep
        description="Confirm your password to set up two-factor authentication."
        submitLabel="Continue"
        pendingLabel="Checking…"
        onCancel={() => show({ view: "idle" })}
        onSubmit={async (password) => {
          const { data, error } = await call(() =>
            authClient.twoFactor.enable({ password }),
          );
          if (error || !data || !("totpURI" in data)) {
            return twoFactorErrorMessage(error);
          }
          show({
            view: "setup",
            totpURI: data.totpURI,
            backupCodes: data.backupCodes,
          });
          return null;
        }}
      />
    );
  }

  if (state.view === "setup") {
    return (
      <SetupStep
        totpURI={state.totpURI}
        backupCodes={state.backupCodes}
        onCancel={() => show({ view: "idle" })}
        onEnabled={() =>
          finish(
            "Two-factor authentication is on. You will be asked for a code when you sign in.",
            true,
          )
        }
      />
    );
  }

  if (state.view === "regenerate") {
    return (
      <PasswordStep
        description="Confirm your password to make new backup codes. Your old codes stop working."
        submitLabel="Make new codes"
        pendingLabel="Making codes…"
        onCancel={() => show({ view: "idle" })}
        onSubmit={async (password) => {
          const { data, error } = await call(() =>
            authClient.twoFactor.generateBackupCodes({ password }),
          );
          if (error || !data) return twoFactorErrorMessage(error);
          show({ view: "codes", backupCodes: data.backupCodes });
          return null;
        }}
      />
    );
  }

  if (state.view === "codes") {
    return (
      <div className="flex flex-col gap-4">
        <BackupCodes codes={state.backupCodes} />
        <div>
          <button
            type="button"
            className={buttonClass}
            onClick={() => show({ view: "idle" })}
          >
            I saved my codes
          </button>
        </div>
      </div>
    );
  }

  if (state.view === "disable") {
    return (
      <PasswordStep
        description="Confirm your password to turn off two-factor authentication. Your authenticator app and backup codes will stop working."
        submitLabel="Turn off"
        pendingLabel="Turning off…"
        onCancel={() => show({ view: "idle" })}
        onSubmit={async (password) => {
          const { error } = await call(() =>
            authClient.twoFactor.disable({ password }),
          );
          if (error) return twoFactorErrorMessage(error);
          finish("Two-factor authentication is off.", false);
          return null;
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div role="status" aria-live="polite">
        {notice ? (
          <p className="rounded-md border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-900 dark:bg-green-950 dark:text-green-200">
            {notice}
          </p>
        ) : null}
      </div>
      <p className="text-sm">
        <span className="font-medium">Status: </span>
        <span>{enabled ? "On" : "Off"}</span>
      </p>
      {enabled ? (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className={buttonClass}
            onClick={() => show({ view: "regenerate" })}
          >
            Make new backup codes
          </button>
          <button
            type="button"
            className={buttonClass}
            onClick={() => show({ view: "disable" })}
          >
            Turn off two-factor authentication
          </button>
        </div>
      ) : hasPassword ? (
        <div>
          <button
            type="button"
            className={buttonClass}
            onClick={() => show({ view: "enable" })}
          >
            Turn on two-factor authentication
          </button>
        </div>
      ) : (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Two-factor authentication protects signing in with your email and
          password, and you sign in with GitHub or Google only. To use it, sign
          out and choose &ldquo;Forgot your password?&rdquo; to set a password
          first.
        </p>
      )}
    </div>
  );
}

/**
 * Asks for the password, then runs `onSubmit`, which answers with an error
 * message or `null` when it moved on.
 */
function PasswordStep({
  description,
  submitLabel,
  pendingLabel,
  onSubmit,
  onCancel,
}: {
  description: string;
  submitLabel: string;
  pendingLabel: string;
  onSubmit: (password: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const password = String(new FormData(form).get("password") ?? "");
    setFormError(null);
    if (!password) {
      setFieldError("Enter your password.");
      const input = form.elements.namedItem("password");
      if (input instanceof HTMLElement) input.focus();
      return;
    }
    setFieldError(undefined);
    setPending(true);
    const error = await onSubmit(password);
    if (error) {
      setFormError(error);
      setPending(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      aria-busy={pending}
      className="flex flex-col gap-4"
    >
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{description}</p>
      <FormError message={formError} />
      <FormField
        id="two-factor-password"
        name="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        autoFocus
        required
        error={fieldError}
      />
      <StepButtons
        pending={pending}
        submit={pending ? pendingLabel : submitLabel}
        onCancel={onCancel}
      />
    </form>
  );
}

/**
 * Shows the QR code, the secret for typing in by hand and the backup codes,
 * then checks one code from the app. Only that check turns 2FA on, so a user
 * who leaves halfway is not locked out by an app they never set up.
 */
function SetupStep({
  totpURI,
  backupCodes,
  onEnabled,
  onCancel,
}: {
  totpURI: string;
  backupCodes: string[];
  onEnabled: () => void;
  onCancel: () => void;
}) {
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const secret = totpSecretFromURI(totpURI);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const code = String(new FormData(form).get("code") ?? "");
    const error = validateTotpCode(code);
    setFieldError(error);
    setFormError(null);
    if (error) {
      const input = form.elements.namedItem("code");
      if (input instanceof HTMLElement) input.focus();
      return;
    }
    setPending(true);
    const { error: apiError } = await call(() =>
      authClient.twoFactor.verifyTotp({ code: normalizeTotpCode(code) }),
    );
    if (apiError) {
      setFormError(twoFactorErrorMessage(apiError));
      setPending(false);
      return;
    }
    onEnabled();
  }

  return (
    <div className="flex flex-col gap-6">
      <Step title={`1. Add ${siteConfig.name} to your authenticator app`}>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Scan the QR code with an app such as 1Password, Google Authenticator
          or Authy.
        </p>
        <TotpQrCode uri={totpURI} />
        {secret ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Can&rsquo;t scan it? Enter this key instead:{" "}
            <code className="font-mono text-zinc-900 dark:text-zinc-100">
              {formatTotpSecret(secret)}
            </code>
          </p>
        ) : null}
      </Step>
      <Step title="2. Save your backup codes">
        <BackupCodes codes={backupCodes} />
      </Step>
      <Step title="3. Enter a code from the app">
        <form
          noValidate
          onSubmit={handleSubmit}
          aria-busy={pending}
          className="flex flex-col gap-4"
        >
          <FormError message={formError} />
          <FormField
            id="two-factor-setup-code"
            name="code"
            label="Authentication code"
            hint={`The ${TOTP_DIGITS}-digit code your app shows now.`}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={TOTP_DIGITS + 2}
            required
            error={fieldError}
          />
          <StepButtons
            pending={pending}
            submit={pending ? "Checking…" : "Turn on"}
            onCancel={onCancel}
          />
        </form>
      </Step>
    </div>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium">{title}</h2>
      {children}
    </section>
  );
}

function StepButtons({
  pending,
  submit,
  onCancel,
}: {
  pending: boolean;
  submit: string;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-3">
      <button type="submit" disabled={pending} className={submitButtonClass}>
        {submit}
      </button>
      <button
        type="button"
        disabled={pending}
        className={buttonClass}
        onClick={onCancel}
      >
        Cancel
      </button>
    </div>
  );
}

/**
 * The `otpauth://` URI as a QR code. It is drawn here in the browser as an
 * SVG; the URI holds the TOTP secret, so it is never sent to a QR service.
 */
function TotpQrCode({ uri }: { uri: string }) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    QRCode.toString(uri, { type: "svg", margin: 1, width: 192 })
      .then((svg) => {
        if (active) {
          setSrc(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
        }
      })
      .catch(() => {
        if (active) setSrc(null);
      });
    return () => {
      active = false;
    };
  }, [uri]);

  if (!src) return <div className="size-48" aria-hidden="true" />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a data URL made here; next/image adds nothing
    <img
      src={src}
      width={192}
      height={192}
      alt="QR code to add this account to your authenticator app"
      className="rounded-md border border-zinc-200 bg-white dark:border-zinc-800"
    />
  );
}

/** The backup codes, with the warning that they are shown only now. */
function BackupCodes({ codes }: { codes: string[] }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Each code signs you in once if you lose your authenticator app. Save
        them somewhere safe now: they will not be shown again.
      </p>
      <ul
        aria-label="Backup codes"
        className="grid grid-cols-2 gap-2 rounded-md border border-zinc-200 p-3 font-mono text-sm dark:border-zinc-800"
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
    </div>
  );
}
