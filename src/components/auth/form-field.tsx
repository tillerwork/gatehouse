import {
  useEffect,
  useRef,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";

type FormFieldProps = {
  id: string;
  name: string;
  label: string;
  /** Short help shown under the input, linked with `aria-describedby`. */
  hint?: string;
  /** Validation message; marks the input `aria-invalid` when set. */
  error?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "name">;

/**
 * A labelled text input with an optional hint and inline error. The label is
 * a real `<label for>`, and the hint and error are tied to the input with
 * `aria-describedby`, so screen readers announce them with the field.
 */
export function FormField({
  id,
  name,
  label,
  hint,
  error,
  className,
  ...inputProps
}: FormFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={[
          "rounded-md border bg-transparent px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-950",
          error
            ? "border-red-600 dark:border-red-500"
            : "border-zinc-300 dark:border-zinc-700",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
        {...inputProps}
      />
      {hint ? (
        <p id={hintId} className="text-sm text-zinc-600 dark:text-zinc-400">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}

type FormErrorProps = {
  message: string | null;
  /**
   * Move keyboard focus to the message each time a new one appears. Auth
   * forms set it: their submit button is disabled while the request runs,
   * which drops focus to the page, so after a failed request focus lands on
   * the error instead and keyboard and screen reader users start from it.
   */
  focusOnShow?: boolean;
};

/** The form-level error box, for errors that belong to no single field. */
export function FormError({ message, focusOnShow = false }: FormErrorProps) {
  const messageRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (focusOnShow && message) messageRef.current?.focus();
  }, [focusOnShow, message]);

  // The live region is always present so the message is announced when it
  // appears, not only when the box is first rendered.
  return (
    <div role="alert" aria-live="assertive">
      {message ? (
        <p
          ref={messageRef}
          tabIndex={focusOnShow ? -1 : undefined}
          className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 dark:border-red-900 dark:bg-red-950 dark:text-red-200 dark:focus-visible:ring-offset-zinc-950"
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}

/** Moves focus to the first field (in form order) that has an error. */
export function focusFirstError(
  form: HTMLFormElement,
  order: readonly string[],
  errors: Partial<Record<string, string>>,
) {
  const first = order.find((name) => errors[name]);
  if (!first) return;
  const field = form.elements.namedItem(first);
  if (field instanceof HTMLElement) field.focus();
}

export const submitButtonClass =
  "rounded-md bg-zinc-900 px-4 py-2 font-medium text-white hover:bg-zinc-700 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300 dark:focus-visible:ring-offset-zinc-950";

type SubmitButtonProps = {
  /** True while the form's request runs. */
  pending: boolean;
  /** What the button says while pending, such as "Signing in…". */
  pendingLabel: string;
  children: ReactNode;
  className?: string;
  /** Ids of elements that describe the button, such as a "Last used" badge. */
  describedBy?: string;
};

/**
 * The submit button of an auth form. While `pending` it is disabled (so the
 * form cannot be sent twice), says `pendingLabel` instead of its label, and
 * is marked `aria-busy`, so assistive technology reports the pending state
 * and not just a greyed-out button.
 */
export function SubmitButton({
  pending,
  pendingLabel,
  children,
  className = submitButtonClass,
  describedBy,
}: SubmitButtonProps) {
  return (
    <button
      type="submit"
      disabled={pending}
      aria-describedby={describedBy}
      aria-busy={pending || undefined}
      className={className}
    >
      {pending ? pendingLabel : children}
    </button>
  );
}
