"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  focusFirstError,
  FormError,
  FormField,
  SubmitButton,
} from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import {
  organizationDetailsChanges,
  organizationDetailsErrorMessage,
  SLUG_CHANGE_WARNING,
  slugWillChange,
} from "@/lib/organization-details";
import {
  isSlugTaken,
  ORGANIZATION_NAME_MAX_LENGTH,
  ORGANIZATION_SLUG_MAX_LENGTH,
  type OrganizationFieldErrors,
  validateNewOrganization,
} from "@/lib/organizations";

const FIELD_ORDER = ["name", "slug"] as const;

const SLUG_HINT = "Lower-case letters, digits and hyphens. Must be unique.";

type OrganizationDetailsFormProps = {
  organizationId: string;
  /** The saved name and slug, which the fields start with. */
  name: string;
  slug: string;
};

/**
 * "Organization details" for the active organization, shown to owners and
 * admins (`canEditOrganization`): renames it and changes its slug. The
 * fields follow the same rules as creating an organization, a new slug
 * comes with a warning that old links stop working, and only what changed
 * is sent to Better Auth's `authClient.organization.update`, which checks
 * the role and the rules again. The page then re-renders with the new
 * values. The flow is in `organization-details.ts`.
 */
export function OrganizationDetailsForm({
  organizationId,
  name: savedName,
  slug: savedSlug,
}: OrganizationDetailsFormProps) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [name, setName] = useState(savedName);
  const [slug, setSlug] = useState(savedSlug);
  const [errors, setErrors] = useState<OrganizationFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  // Set when the server refused a field; focused once the inputs are enabled
  // again, since a disabled input cannot take focus.
  const [focusErrors, setFocusErrors] =
    useState<OrganizationFieldErrors | null>(null);

  useEffect(() => {
    if (pending || !focusErrors || !formRef.current) return;
    focusFirstError(formRef.current, FIELD_ORDER, focusErrors);
    setFocusErrors(null);
  }, [pending, focusErrors]);

  const slugChanging = slugWillChange(savedSlug, slug);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = { name: name.trim(), slug };
    const fieldErrors = validateNewOrganization(values);
    setErrors(fieldErrors);
    setFormError(null);
    setStatus("");
    if (Object.keys(fieldErrors).length > 0) {
      if (formRef.current) {
        focusFirstError(formRef.current, FIELD_ORDER, fieldErrors);
      }
      return;
    }

    const changes = organizationDetailsChanges(
      { name: savedName, slug: savedSlug },
      values,
    );
    if (Object.keys(changes).length === 0) {
      setStatus("Nothing to save.");
      return;
    }

    setPending(true);
    try {
      const { error } = await authClient.organization.update({
        organizationId,
        data: changes,
      });
      if (error) {
        if (isSlugTaken(error)) {
          const slugErrors = { slug: organizationDetailsErrorMessage(error) };
          setErrors(slugErrors);
          setFocusErrors(slugErrors);
        } else {
          setFormError(organizationDetailsErrorMessage(error));
        }
        return;
      }
      setName(values.name);
      setStatus("Saved.");
      router.refresh();
    } catch {
      setFormError(organizationDetailsErrorMessage(null));
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      aria-labelledby="organization-details-heading"
      className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
    >
      <h2 id="organization-details-heading" className="text-lg font-semibold">
        Organization details
      </h2>
      <form
        ref={formRef}
        className="flex flex-col gap-4"
        onSubmit={onSubmit}
        noValidate
      >
        <FormError message={formError} focusOnShow />
        <FormField
          id="organization-details-name"
          name="name"
          label="Name"
          autoComplete="organization"
          maxLength={ORGANIZATION_NAME_MAX_LENGTH}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={errors.name}
          disabled={pending}
        />
        <FormField
          id="organization-details-slug"
          name="slug"
          label="Slug"
          hint={
            slugChanging ? `${SLUG_HINT} ${SLUG_CHANGE_WARNING}` : SLUG_HINT
          }
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={ORGANIZATION_SLUG_MAX_LENGTH}
          value={slug}
          onChange={(event) => setSlug(event.target.value.toLowerCase())}
          error={errors.slug}
          disabled={pending}
        />
        <div className="flex items-center gap-4">
          <SubmitButton pending={pending} pendingLabel="Saving…">
            Save details
          </SubmitButton>
          <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
            {status}
          </p>
        </div>
      </form>
    </section>
  );
}
