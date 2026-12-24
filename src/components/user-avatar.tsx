"use client";

import { useState } from "react";
import { avatarUrl, initials, type DisplayUser } from "@/lib/user-display";

const sizes = {
  sm: { pixels: 32, box: "size-8", text: "text-xs" },
  lg: { pixels: 64, box: "size-16", text: "text-xl" },
} as const;

type UserAvatarProps = {
  user: DisplayUser;
  /** `sm` (32px, the header) or `lg` (64px, the dashboard). Defaults to `sm`. */
  size?: keyof typeof sizes;
};

/**
 * A round avatar: the user's image when they have one and it loads, otherwise
 * their initials. Decorative (`alt=""`, `aria-hidden`), because the name is
 * always shown or announced next to it.
 */
export function UserAvatar({ user, size = "sm" }: UserAvatarProps) {
  const { pixels, box, text } = sizes[size];
  const src = avatarUrl(user);
  // Remember which URL failed, so a new image after a profile change is tried.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (src && src !== failedSrc) {
    return (
      // Avatars come from whichever OAuth provider the user signed in with, so
      // the host is not known ahead of time for `next/image`'s remotePatterns.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        aria-hidden="true"
        width={pixels}
        height={pixels}
        referrerPolicy="no-referrer"
        onError={() => setFailedSrc(src)}
        className={`${box} shrink-0 rounded-full object-cover`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      data-testid="avatar-initials"
      className={`flex ${box} shrink-0 items-center justify-center rounded-full bg-zinc-200 ${text} font-semibold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200`}
    >
      {initials(user)}
    </span>
  );
}
