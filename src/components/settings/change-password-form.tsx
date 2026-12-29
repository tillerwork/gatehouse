"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  FormError,
  FormField,
  focusFirstError,
  submitButtonClass,
} from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import { hasErrors, type FieldErrors } from "@/lib/auth-validation";
import {
  REVOKE_OTHER_SESSIONS_BY_DEFAULT,
  changePasswordErrorMessage,
  changePasswordSuccessMessage,
  validateChangePassword,
  type ChangePasswordValues,
} from "@/lib/change-password";
import { passwordPolicy } from "@/lib/password-policy";

const FIELD_ORDER = [
  "currentPassword",
  "newPassword",
  "confirmPassword",
] as const;

/**
 * Changes the signed-in user's password: the current one, the new one twice,
 * and whether to sign out every other device (checked by default). Better
 * Auth checks the current password and the session again; see
 * `change-password.ts`.
 */
export function ChangePasswordForm() {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors<ChangePasswordValues>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const values: ChangePasswordValues = {
      currentPassword: String(data.get("currentPassword") ?? ""),
      newPassword: String(data.get("newPassword") ?? ""),
      confirmPassword: String(data.get("confirmPassword") ?? ""),
    };
    const revokeOtherSessions = data.get("revokeOtherSessions") === "on";

    const fieldErrors = validateChangePassword(values);
    setErrors(fieldErrors);
    setFormError(null);
    setNotice(null);
    if (hasErrors(fieldErrors)) {
      focusFirstError(form, FIELD_ORDER, fieldErrors);
      return;
    }

    setPending(true);
    try {
      const { error } = await authClient.changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
        revokeOtherSessions,
      });
      if (error) {
        setFormError(changePasswordErrorMessage(error));
        return;
      }
      form.reset();
      setNotice(changePasswordSuccessMessage(revokeOtherSessions));
      // Server-rendered parts (such as the sessions list) read the new state.
      router.refresh();
    } catch {
      setFormError(changePasswordErrorMessage(null));
    } finally {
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
      <div role="status" aria-live="polite">
        {notice ? (
          <p className="rounded-md border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-900 dark:bg-green-950 dark:text-green-200">
            {notice}
          </p>
        ) : null}
      </div>
      <FormError message={formError} />
      <FormField
        id="change-password-current"
        name="currentPassword"
        label="Current password"
        type="password"
        autoComplete="current-password"
        required
        disabled={pending}
        error={errors.currentPassword}
      />
      <FormField
        id="change-password-new"
        name="newPassword"
        label="New password"
        type="password"
        autoComplete="new-password"
        required
        disabled={pending}
        hint={`At least ${passwordPolicy.minLength} characters.`}
        error={errors.newPassword}
      />
      <FormField
        id="change-password-confirm"
        name="confirmPassword"
        label="Confirm new password"
        type="password"
        autoComplete="new-password"
        required
        disabled={pending}
        error={errors.confirmPassword}
      />
      <div className="flex items-start gap-2">
        <input
          id="change-password-revoke-other-sessions"
          name="revokeOtherSessions"
          type="checkbox"
          defaultChecked={REVOKE_OTHER_SESSIONS_BY_DEFAULT}
          disabled={pending}
          aria-describedby="change-password-revoke-other-sessions-hint"
          className="mt-1 size-4 rounded border-zinc-300 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:border-zinc-700"
        />
        <div className="flex flex-col gap-0.5">
          <label
            htmlFor="change-password-revoke-other-sessions"
            className="text-sm font-medium"
          >
            Sign out of all other devices
          </label>
          <p
            id="change-password-revoke-other-sessions-hint"
            className="text-sm text-zinc-600 dark:text-zinc-400"
          >
            Recommended if you think someone else knows your old password.
          </p>
        </div>
      </div>
      <div>
        <button type="submit" disabled={pending} className={submitButtonClass}>
          {pending ? "Changing password…" : "Change password"}
        </button>
      </div>
    </form>
  );
}
