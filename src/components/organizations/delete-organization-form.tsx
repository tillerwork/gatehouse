"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FormError, FormField } from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import {
  deleteOrganizationErrorMessage,
  slugConfirmationMatches,
} from "@/lib/delete-organization";

const deleteButtonClass =
  "rounded-md bg-red-700 px-4 py-2 font-medium text-white hover:bg-red-800 focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:bg-red-600 dark:hover:bg-red-500 dark:focus-visible:ring-offset-zinc-950";

type DeleteOrganizationFormProps = {
  organizationId: string;
  organizationName: string;
  /** The organization's slug, which the owner types to confirm. */
  organizationSlug: string;
};

/**
 * The organization danger zone, shown to owners only: deletes the active
 * organization for good. The owner types its slug to confirm; until it
 * matches, the button stays disabled and nothing is sent. It calls Better
 * Auth's `authClient.organization.delete`, which checks the role again,
 * then re-renders the page. The flow is in `delete-organization.ts`.
 */
export function DeleteOrganizationForm({
  organizationId,
  organizationName,
  organizationSlug,
}: DeleteOrganizationFormProps) {
  const router = useRouter();
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirmed = slugConfirmationMatches(confirmation, organizationSlug);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmed || pending) return;
    setPending(true);
    setError(null);
    try {
      const { error: deleteError } = await authClient.organization.delete({
        organizationId,
      });
      if (deleteError) {
        setError(deleteOrganizationErrorMessage(deleteError));
        setPending(false);
        return;
      }
      // The organization is gone from this page once it re-renders; stay
      // pending until then so the button cannot be pressed again.
      router.refresh();
    } catch {
      setError(deleteOrganizationErrorMessage(null));
      setPending(false);
    }
  }

  return (
    <section
      aria-labelledby="delete-organization-heading"
      className="flex flex-col gap-4 rounded-lg border border-red-300 p-4 dark:border-red-900"
    >
      <div className="flex flex-col gap-1">
        <h2 id="delete-organization-heading" className="text-lg font-semibold">
          Delete {organizationName}
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Deleting the organization removes every member and pending invitation,
          and it stops being anyone&apos;s active organization. This cannot be
          undone.
        </p>
      </div>
      <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
        <FormError message={error} focusOnShow />
        <FormField
          id="delete-organization-confirmation"
          name="confirmation"
          label={`Type ${organizationSlug} to confirm`}
          type="text"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          disabled={pending}
        />
        <div>
          <button
            type="submit"
            className={deleteButtonClass}
            disabled={!confirmed || pending}
            aria-busy={pending || undefined}
          >
            {pending ? "Deleting organization…" : "Delete organization"}
          </button>
        </div>
      </form>
    </section>
  );
}
