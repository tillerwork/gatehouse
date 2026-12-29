"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  FormError,
  FormField,
  focusFirstError,
  submitButtonClass,
} from "@/components/auth/form-field";
import { UserAvatar } from "@/components/user-avatar";
import { authClient } from "@/lib/auth-client";
import {
  PROFILE_NAME_MAX_LENGTH,
  profileErrorMessage,
  profileUpdate,
  validateProfile,
  type ProfileErrors,
  type ProfileValues,
} from "@/lib/profile";

const FIELD_ORDER = ["name", "image"] as const;

type ProfileFormProps = {
  /** The account's email, shown in the avatar preview's initials fallback. */
  email: string;
  /** The saved display name; may be empty. */
  name: string;
  /** The saved avatar URL, or `null`. */
  image: string | null;
};

/**
 * Edits the signed-in user's display name and avatar URL. The values are
 * checked with the rules in `profile.ts` before they are sent to Better
 * Auth's `updateUser`, and the server checks them again
 * (`profile-plugin.ts`). On success the header updates by itself (Better
 * Auth refreshes the session) and `router.refresh()` re-renders the server
 * pages, such as the dashboard's profile card.
 */
export function ProfileForm({ email, name, image }: ProfileFormProps) {
  const router = useRouter();
  const [values, setValues] = useState<ProfileValues>({
    name,
    image: image ?? "",
  });
  const [fieldErrors, setFieldErrors] = useState<ProfileErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);

  function update(field: keyof ProfileValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setSaved(false);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const errors = validateProfile(values);
    setFieldErrors(errors);
    setError(null);
    setSaved(false);
    if (Object.keys(errors).length > 0) {
      focusFirstError(form, FIELD_ORDER, errors);
      return;
    }
    const body = profileUpdate(values);
    setPending(true);
    try {
      const { error: updateError } = await authClient.updateUser(body);
      if (updateError) {
        setError(profileErrorMessage(updateError));
        return;
      }
      setValues({ name: body.name, image: body.image ?? "" });
      setSaved(true);
      router.refresh();
    } catch {
      setError(profileErrorMessage(null));
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      aria-labelledby="profile-heading"
      className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
    >
      <div className="flex items-center gap-4">
        <UserAvatar
          user={{ name: values.name, email, image: values.image }}
          size="lg"
        />
        <div className="flex flex-col gap-1">
          <h2 id="profile-heading" className="text-lg font-semibold">
            Name and avatar
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Shown in the header, on your dashboard and to people in your
            organizations.
          </p>
        </div>
      </div>
      <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
        <FormError message={error} />
        <FormField
          id="profile-name"
          name="name"
          label="Name"
          autoComplete="name"
          maxLength={PROFILE_NAME_MAX_LENGTH * 2}
          hint={`Up to ${PROFILE_NAME_MAX_LENGTH} characters.`}
          error={fieldErrors.name}
          value={values.name}
          onChange={(event) => update("name", event.target.value)}
          disabled={pending}
        />
        <FormField
          id="profile-image"
          name="image"
          label="Avatar image URL (optional)"
          type="url"
          inputMode="url"
          autoComplete="photo"
          spellCheck={false}
          placeholder="https://"
          hint="A link to an image that starts with https://. Leave it empty to show your initials."
          error={fieldErrors.image}
          value={values.image}
          onChange={(event) => update("image", event.target.value)}
          disabled={pending}
        />
        <div className="flex items-center gap-3">
          <button
            type="submit"
            className={submitButtonClass}
            disabled={pending}
          >
            {pending ? "Saving…" : "Save profile"}
          </button>
          <p
            role="status"
            aria-live="polite"
            className="text-sm text-green-800 dark:text-green-300"
          >
            {saved ? "Profile saved." : ""}
          </p>
        </div>
      </form>
    </section>
  );
}
