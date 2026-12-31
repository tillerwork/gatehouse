"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import {
  API_KEY_EXPIRY_OPTIONS,
  API_KEY_HEADER,
  apiKeyExpiresIn,
  DEFAULT_API_KEY_EXPIRY,
  validateApiKeyName,
} from "@/lib/api-keys";
import { authErrorMessage } from "@/lib/auth-validation";

const buttonClass =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:border-zinc-700 dark:hover:bg-zinc-900";

/**
 * Creates an API key with a name and an expiry (see `api-keys.ts`) through
 * `authClient.apiKey.create`. Better Auth answers with the full key once;
 * the form shows it with a Copy button until the user clicks Done, and it is
 * never shown again (the list only has its first characters). The page
 * re-renders with the new key in the list.
 */
export function CreateApiKeyForm() {
  const router = useRouter();
  const expiryId = useId();
  const [nameError, setNameError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<{ name: string; key: string } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const name = String(data.get("name") ?? "").trim();
    const expiresIn = apiKeyExpiresIn(String(data.get("expiresIn") ?? ""));

    const error = validateApiKeyName(name);
    setNameError(error);
    setFormError(null);
    if (error) {
      const field = form.elements.namedItem("name");
      if (field instanceof HTMLElement) field.focus();
      return;
    }
    if (expiresIn === undefined) {
      setFormError("Choose when the key expires.");
      return;
    }

    setPending(true);
    try {
      const result = await authClient.apiKey.create({ name, expiresIn });
      if (result.error || !result.data) {
        setFormError(authErrorMessage(result.error));
        return;
      }
      form.reset();
      setCopied(false);
      setCreated({ name, key: result.data.key });
      router.refresh();
    } catch {
      setFormError(authErrorMessage(null));
    } finally {
      setPending(false);
    }
  }

  async function copyKey() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.key);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  if (created) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col gap-3 rounded-lg border border-zinc-300 p-4 dark:border-zinc-700"
      >
        <p className="font-medium">Your new key “{created.name}”</p>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Copy it now and keep it somewhere safe. You will not see it again.
          Send it in the <code>{API_KEY_HEADER}</code> header.
        </p>
        <label htmlFor="new-api-key" className="sr-only">
          New API key
        </label>
        <input
          id="new-api-key"
          readOnly
          value={created.key}
          spellCheck={false}
          className="rounded-md border border-zinc-300 bg-zinc-50 px-3 py-2 font-mono text-sm dark:border-zinc-700 dark:bg-zinc-900"
          onFocus={(event) => event.currentTarget.select()}
        />
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={buttonClass} onClick={copyKey}>
            {copied ? "Copied" : "Copy key"}
          </button>
          <button
            type="button"
            className={buttonClass}
            onClick={() => setCreated(null)}
          >
            Done
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      aria-busy={pending}
      aria-labelledby="create-api-key-heading"
      className="flex flex-col gap-4"
    >
      <h2 id="create-api-key-heading" className="text-lg font-medium">
        Create a key
      </h2>
      <FormError message={formError} focusOnShow />
      <FormField
        id="api-key-name"
        name="name"
        label="Name"
        type="text"
        autoComplete="off"
        hint="Something to tell your keys apart, such as “Deploy script”."
        required
        error={nameError}
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={expiryId} className="text-sm font-medium">
          Expires
        </label>
        <select
          id={expiryId}
          name="expiresIn"
          defaultValue={DEFAULT_API_KEY_EXPIRY}
          className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-base focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none dark:border-zinc-700"
        >
          {API_KEY_EXPIRY_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <SubmitButton pending={pending} pendingLabel="Creating…">
        Create key
      </SubmitButton>
    </form>
  );
}
