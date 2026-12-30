"use client";

import { useSyncExternalStore } from "react";
import { browserSupportsPasskeys } from "@/lib/passkey";

/** Support for passkeys does not change while the page is open. */
function subscribe() {
  return () => {};
}

/**
 * Whether this browser can use passkeys: `null` while rendering on the
 * server and during hydration (the server cannot know), then `true` or
 * `false`. Passkey buttons and forms render only once it is `true`.
 */
export function usePasskeySupport(): boolean | null {
  return useSyncExternalStore(
    subscribe,
    () => browserSupportsPasskeys(window),
    () => null,
  );
}
