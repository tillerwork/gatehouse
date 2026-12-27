"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormError, submitButtonClass } from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import { invitationErrorMessage } from "@/lib/invitations";
import { ORGANIZATIONS_SETTINGS_PATH } from "@/lib/organizations";

const declineButtonClass =
  "rounded-md border border-zinc-300 px-4 py-2 font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800 dark:focus-visible:ring-offset-zinc-950";

type InvitationResponseProps = {
  invitationId: string;
  organizationName: string;
};

/**
 * Accept and Decline for one invitation. Accepting makes the user a member
 * with the invited role and the organization their active one, then opens
 * `/settings/organizations`; declining marks the invitation declined so it
 * cannot be used later. Better Auth refuses both unless the signed-in user's
 * verified email is the invited one and the invitation is still pending (and,
 * to accept, not expired).
 */
export function InvitationResponse({
  invitationId,
  organizationName,
}: InvitationResponseProps) {
  const router = useRouter();
  const [pending, setPending] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [declined, setDeclined] = useState(false);

  async function respond(choice: "accept" | "decline") {
    if (pending) return;
    setPending(choice);
    setError(null);
    try {
      const { error: callError } =
        choice === "accept"
          ? await authClient.organization.acceptInvitation({ invitationId })
          : await authClient.organization.rejectInvitation({ invitationId });
      if (callError) {
        setError(invitationErrorMessage(callError));
        return;
      }
      if (choice === "accept") {
        router.push(ORGANIZATIONS_SETTINGS_PATH);
        router.refresh();
      } else {
        setDeclined(true);
      }
    } catch {
      setError(invitationErrorMessage(null));
    } finally {
      setPending(null);
    }
  }

  if (declined) {
    return (
      <p role="status" className="text-zinc-600 dark:text-zinc-400">
        You declined the invitation to {organizationName}.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <FormError message={error} />
      <div className="flex items-center gap-3">
        <button
          type="button"
          className={submitButtonClass}
          disabled={pending !== null}
          onClick={() => void respond("accept")}
        >
          {pending === "accept" ? "Joining…" : `Join ${organizationName}`}
        </button>
        <button
          type="button"
          className={declineButtonClass}
          disabled={pending !== null}
          onClick={() => void respond("decline")}
        >
          {pending === "decline" ? "Declining…" : "Decline"}
        </button>
      </div>
    </div>
  );
}
