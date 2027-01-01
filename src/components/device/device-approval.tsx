"use client";

import { useState, type FormEvent } from "react";
import {
  FormError,
  FormField,
  SubmitButton,
  submitButtonClass,
} from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import {
  deviceClientName,
  deviceErrorMessage,
  formatUserCode,
  normalizeUserCode,
  validateUserCode,
} from "@/lib/device-authorization";

const denyButtonClass =
  "rounded-md border border-zinc-300 px-4 py-2 font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800 dark:focus-visible:ring-offset-zinc-950";

type DeviceApprovalProps = {
  /** The code from `?user_code=`, filled in but not sent until the user does. */
  initialCode?: string;
  /** The signed-in user's email, shown so they know which account approves. */
  signedInAs: string;
};

type Step =
  | { kind: "enter" }
  | { kind: "review"; userCode: string; clientName: string }
  | { kind: "done"; approved: boolean; clientName: string };

/**
 * The `/device` page's steps: enter the code shown on the device, see which
 * client asked, then approve or deny it. Looking the code up (`GET /device`)
 * claims it for the signed-in user, so no one else can approve it after
 * that; a code someone else already claimed shows no client and cannot be
 * approved. Nothing is approved without a click on "Approve", even when the
 * code came filled in from a link. Better Auth checks the session, the code,
 * its expiry and its owner again on approve and deny.
 */
export function DeviceApproval({
  initialCode = "",
  signedInAs,
}: DeviceApprovalProps) {
  const [step, setStep] = useState<Step>({ kind: "enter" });
  const [code, setCode] = useState(() => formatUserCode(initialCode));
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"lookup" | "approve" | "deny" | null>(
    null,
  );

  async function lookUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const invalid = validateUserCode(code);
    setFieldError(invalid ?? undefined);
    setError(null);
    if (invalid) return;

    const userCode = normalizeUserCode(code);
    setPending("lookup");
    try {
      const { data, error: callError } = await authClient.device({
        query: { user_code: userCode },
      });
      if (callError || !data) {
        setError(deviceErrorMessage(callError));
        return;
      }
      if (data.status !== "pending") {
        setError(
          deviceErrorMessage({
            error: "invalid_request",
            error_description: "Device code already processed",
          }),
        );
        return;
      }
      // Better Auth returns the client only to the user who claimed the code.
      if (!data.client_id) {
        setError(deviceErrorMessage({ error: "access_denied" }));
        return;
      }
      setStep({
        kind: "review",
        userCode,
        clientName: deviceClientName(data.client_id),
      });
    } catch {
      setError(deviceErrorMessage(null));
    } finally {
      setPending(null);
    }
  }

  async function answer(choice: "approve" | "deny") {
    if (pending || step.kind !== "review") return;
    setPending(choice);
    setError(null);
    try {
      const body = { userCode: step.userCode };
      const { error: callError } =
        choice === "approve"
          ? await authClient.device.approve(body)
          : await authClient.device.deny(body);
      if (callError) {
        setError(deviceErrorMessage(callError));
        return;
      }
      setStep({
        kind: "done",
        approved: choice === "approve",
        clientName: step.clientName,
      });
    } catch {
      setError(deviceErrorMessage(null));
    } finally {
      setPending(null);
    }
  }

  if (step.kind === "done") {
    return (
      <p role="status" className="text-zinc-600 dark:text-zinc-400">
        {step.approved
          ? `${step.clientName} is signed in as ${signedInAs}. You can close this page and go back to your device.`
          : `You denied the request from ${step.clientName}. It was not signed in.`}
      </p>
    );
  }

  if (step.kind === "review") {
    return (
      <div className="flex flex-col gap-4">
        <p>
          <strong>{step.clientName}</strong> wants to sign in to your account (
          {signedInAs}) with the code{" "}
          <code className="font-mono">{formatUserCode(step.userCode)}</code>.
          Approve only if you started this sign-in and the code matches the one
          on your device.
        </p>
        <FormError message={error} focusOnShow />
        <div className="flex items-center gap-3">
          <button
            type="button"
            className={submitButtonClass}
            disabled={pending !== null}
            aria-busy={pending === "approve" || undefined}
            onClick={() => void answer("approve")}
          >
            {pending === "approve" ? "Approving…" : "Approve"}
          </button>
          <button
            type="button"
            className={denyButtonClass}
            disabled={pending !== null}
            aria-busy={pending === "deny" || undefined}
            onClick={() => void answer("deny")}
          >
            {pending === "deny" ? "Denying…" : "Deny"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void lookUp(event)}
      className="flex flex-col gap-4"
    >
      <FormError message={error} focusOnShow />
      <FormField
        id="device-user-code"
        name="userCode"
        label="Device code"
        hint="The 8-character code shown on your device, such as ABCD-EFGH."
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        value={code}
        error={fieldError}
        onChange={(event) => setCode(event.target.value)}
      />
      <SubmitButton pending={pending === "lookup"} pendingLabel="Checking…">
        Continue
      </SubmitButton>
    </form>
  );
}
