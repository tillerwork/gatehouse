"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  focusFirstError,
  FormError,
  FormField,
  submitButtonClass,
} from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import {
  isSlugTaken,
  ORGANIZATION_NAME_MAX_LENGTH,
  ORGANIZATION_SLUG_MAX_LENGTH,
  organizationErrorMessage,
  type OrganizationFieldErrors,
  slugify,
  validateNewOrganization,
} from "@/lib/organizations";

const FIELD_ORDER = ["name", "slug"] as const;

/**
 * Creates an organization with a name and a slug. The slug follows the name
 * (see `slugify`) until the user edits it. Better Auth makes the creator the
 * owner and the new organization the active one; the page then re-renders
 * with it in the list and in the header switcher.
 */
export function CreateOrganizationForm() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [errors, setErrors] = useState<OrganizationFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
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

  function onNameChange(value: string) {
    setName(value);
    if (!slugEdited) setSlug(slugify(value));
  }

  function onSlugChange(value: string) {
    setSlugEdited(true);
    setSlug(value.toLowerCase());
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = { name: name.trim(), slug };
    const fieldErrors = validateNewOrganization(values);
    setErrors(fieldErrors);
    setFormError(null);
    setCreated(null);
    if (Object.keys(fieldErrors).length > 0) {
      if (formRef.current) {
        focusFirstError(formRef.current, FIELD_ORDER, fieldErrors);
      }
      return;
    }

    setPending(true);
    try {
      const { error } = await authClient.organization.create(values);
      if (error) {
        if (isSlugTaken(error)) {
          const slugErrors = { slug: organizationErrorMessage(error) };
          setErrors(slugErrors);
          setFocusErrors(slugErrors);
        } else {
          setFormError(organizationErrorMessage(error));
        }
        return;
      }
      setCreated(values.name);
      setName("");
      setSlug("");
      setSlugEdited(false);
      router.refresh();
    } catch {
      setFormError(organizationErrorMessage(null));
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      aria-labelledby="create-organization-heading"
      className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
    >
      <h2 id="create-organization-heading" className="text-lg font-semibold">
        Create an organization
      </h2>
      <form
        ref={formRef}
        className="flex flex-col gap-4"
        onSubmit={onSubmit}
        noValidate
      >
        <FormError message={formError} />
        <FormField
          id="organization-name"
          name="name"
          label="Name"
          autoComplete="organization"
          maxLength={ORGANIZATION_NAME_MAX_LENGTH}
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          error={errors.name}
          disabled={pending}
        />
        <FormField
          id="organization-slug"
          name="slug"
          label="Slug"
          hint="Lower-case letters, digits and hyphens. Must be unique."
          autoComplete="off"
          spellCheck={false}
          maxLength={ORGANIZATION_SLUG_MAX_LENGTH}
          value={slug}
          onChange={(event) => onSlugChange(event.target.value)}
          error={errors.slug}
          disabled={pending}
        />
        <div className="flex items-center gap-4">
          <button
            type="submit"
            className={submitButtonClass}
            disabled={pending}
          >
            {pending ? "Creating…" : "Create organization"}
          </button>
          <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
            {created
              ? `Created ${created}. It is now your active organization.`
              : ""}
          </p>
        </div>
      </form>
    </section>
  );
}
