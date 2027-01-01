"use client";

import { useId, useSyncExternalStore, type ReactNode } from "react";
import { useTranslator } from "@/components/i18n/i18n-provider";
import { authClient } from "@/lib/auth-client";
import {
  lastUsedSignInOption,
  type SignInOption,
} from "@/lib/last-login-method";

// The cookie only changes when the user signs in, which leaves this page.
const subscribe = () => () => {};

/**
 * The `/sign-in` option the user signed in with last, from the cookie set by
 * Better Auth's `lastLoginMethod` plugin, or `null` when the cookie is
 * missing or holds an unknown value. `null` while rendering on the server
 * and hydrating, so the server HTML and the first client render agree.
 */
export function useLastUsedSignIn(): SignInOption | null {
  return useSyncExternalStore(
    subscribe,
    () => lastUsedSignInOption(authClient.getLastUsedLoginMethod()),
    () => null,
  );
}

/**
 * Wraps one sign-in control and, when it is the last used option, shows a
 * "Last used" badge on it, in the page's language. The control gets the
 * badge's id to put in `aria-describedby`, so screen readers announce the
 * badge with it; otherwise it gets `undefined`. The badge is fixed text: the
 * cookie value is never rendered.
 */
export function LastUsedMarker({
  option,
  children,
}: {
  option: SignInOption;
  children: (describedBy: string | undefined) => ReactNode;
}) {
  const lastUsed = useLastUsedSignIn();
  const { t } = useTranslator();
  const id = useId();
  const show = lastUsed === option;

  return (
    <div className="relative flex flex-col">
      {children(show ? id : undefined)}
      {show ? (
        <span
          id={id}
          className="pointer-events-none absolute -top-2.5 right-3 rounded-full border border-zinc-300 bg-white px-2 text-xs leading-5 font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
        >
          {t("signIn.lastUsed")}
        </span>
      ) : null}
    </div>
  );
}
