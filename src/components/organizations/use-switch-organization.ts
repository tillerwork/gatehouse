"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { organizationErrorMessage } from "@/lib/organizations";

/**
 * Makes an organization the session's active one with
 * `authClient.organization.setActive`, then re-renders the server
 * components so pages show the new organization. Better Auth refuses an
 * organization the user is not a member of.
 */
export function useSwitchOrganization() {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function switchTo(organizationId: string): Promise<boolean> {
    if (pendingId) return false;
    setPendingId(organizationId);
    setError(null);
    try {
      const { error: setActiveError } = await authClient.organization.setActive(
        { organizationId },
      );
      if (setActiveError) {
        setError(organizationErrorMessage(setActiveError));
        return false;
      }
      router.refresh();
      return true;
    } catch {
      setError(organizationErrorMessage(null));
      return false;
    } finally {
      setPendingId(null);
    }
  }

  return { switchTo, pendingId, error };
}
