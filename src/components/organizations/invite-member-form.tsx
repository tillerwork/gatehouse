"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  focusFirstError,
  FormError,
  FormField,
  submitButtonClass,
} from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import {
  INVITABLE_ROLES,
  type InvitableRole,
  invitationErrorMessage,
  type InviteFieldErrors,
  roleLabel,
  validateInvite,
} from "@/lib/invitations";

const FIELD_ORDER = ["email", "role"] as const;

type InviteMemberFormProps = {
  /** The organization people are invited to (the active one). */
  organizationId: string;
  organizationName: string;
};

/**
 * Invites someone to an organization by email, as a member or an admin.
 * Better Auth checks that the signed-in user is an owner or admin there,
 * saves the invitation and emails a link to `/invitations/<id>`; see
 * `invitations.ts`. The page shows this form only to owners and admins.
 */
export function InviteMemberForm({
  organizationId,
  organizationName,
}: InviteMemberFormProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InvitableRole>("member");
  const [errors, setErrors] = useState<InviteFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Set when the server refused the email; focused once the inputs are
  // enabled again, since a disabled input cannot take focus.
  const [focusErrors, setFocusErrors] = useState<InviteFieldErrors | null>(
    null,
  );

  useEffect(() => {
    if (pending || !focusErrors || !formRef.current) return;
    focusFirstError(formRef.current, FIELD_ORDER, focusErrors);
    setFocusErrors(null);
  }, [pending, focusErrors]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = { email: email.trim(), role };
    const fieldErrors = validateInvite(values);
    setErrors(fieldErrors);
    setFormError(null);
    setSentTo(null);
    if (Object.keys(fieldErrors).length > 0) {
      if (formRef.current) {
        focusFirstError(formRef.current, FIELD_ORDER, fieldErrors);
      }
      return;
    }

    setPending(true);
    try {
      const { error } = await authClient.organization.inviteMember({
        email: values.email,
        role: values.role,
        organizationId,
      });
      if (error) {
        const message = invitationErrorMessage(error);
        if (error.code === "INVALID_EMAIL") {
          const emailErrors = { email: message };
          setErrors(emailErrors);
          setFocusErrors(emailErrors);
        } else {
          setFormError(message);
        }
        return;
      }
      setSentTo(values.email);
      setEmail("");
      setRole("member");
    } catch {
      setFormError(invitationErrorMessage(null));
    } finally {
      setPending(false);
    }
  }

  const roleErrorId = errors.role ? "invite-role-error" : undefined;

  return (
    <section
      aria-labelledby="invite-member-heading"
      className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
    >
      <div className="flex flex-col gap-1">
        <h2 id="invite-member-heading" className="text-lg font-semibold">
          Invite people to {organizationName}
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          They get an email with a link. Only someone signed in with that email
          address can accept it.
        </p>
      </div>
      <form
        ref={formRef}
        className="flex flex-col gap-4"
        onSubmit={onSubmit}
        noValidate
      >
        <FormError message={formError} />
        <FormField
          id="invite-email"
          name="email"
          type="email"
          label="Email"
          autoComplete="off"
          spellCheck={false}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email}
          disabled={pending}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="invite-role" className="text-sm font-medium">
            Role
          </label>
          <select
            id="invite-role"
            name="role"
            value={role}
            onChange={(event) => setRole(event.target.value as InvitableRole)}
            aria-invalid={errors.role ? true : undefined}
            aria-describedby={roleErrorId}
            disabled={pending}
            className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:ring-offset-2 dark:border-zinc-700 dark:focus-visible:ring-offset-zinc-950"
          >
            {INVITABLE_ROLES.map((value) => (
              <option key={value} value={value}>
                {roleLabel(value)}
              </option>
            ))}
          </select>
          {errors.role ? (
            <p
              id={roleErrorId}
              className="text-sm text-red-700 dark:text-red-400"
            >
              {errors.role}
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-4">
          <button
            type="submit"
            className={submitButtonClass}
            disabled={pending}
          >
            {pending ? "Sending…" : "Send invitation"}
          </button>
          <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
            {sentTo ? `Invitation sent to ${sentTo}.` : ""}
          </p>
        </div>
      </form>
    </section>
  );
}
