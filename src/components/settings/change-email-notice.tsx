"use client";

import { useSearchParams } from "next/navigation";
import { changeEmailState, type ChangeEmailState } from "@/lib/change-email";

const copy: Record<
  Exclude<ChangeEmailState, "none">,
  { tone: "success" | "error"; title: string; body: string }
> = {
  changed: {
    tone: "success",
    title: "Email changed",
    body: "Your account now uses the address below. Sign in with it from now on.",
  },
  expired: {
    tone: "error",
    title: "That link has expired",
    body: "Links to change your email work for one hour. Your email has not changed; ask for a new link below.",
  },
  invalid: {
    tone: "error",
    title: "That link is not valid",
    body: "It may be incomplete, already used, replaced by a newer one, or meant for another account. Your email has not changed; ask for a new link below if you still want to change it.",
  },
};

const toneClass = {
  success:
    "border-green-300 bg-green-50 text-green-900 dark:border-green-900 dark:bg-green-950 dark:text-green-100",
  error:
    "border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200",
};

/**
 * What happened to a change-email link, read from the query string Better
 * Auth redirects to (`email=changed`, maybe with an `error`; see
 * `changeEmailState`). Shows nothing on a normal visit. Render inside
 * `<Suspense>`: it reads search params on the client.
 */
export function ChangeEmailNotice() {
  const state = changeEmailState(useSearchParams());
  if (state === "none") return null;
  const { tone, title, body } = copy[state];

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      data-state={state}
      className={`flex flex-col gap-1 rounded-md border px-3 py-2 text-sm ${toneClass[tone]}`}
    >
      <p className="font-semibold">{title}</p>
      <p>{body}</p>
    </div>
  );
}
