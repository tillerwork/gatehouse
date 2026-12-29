/**
 * Shared pieces of profile settings (display name and avatar). Pure and free
 * of server-only imports, so the profile form and the auth server use the
 * same rules.
 *
 * The flow: `ProfileForm` on `/settings/profile` checks the values with
 * `validateProfile`, then saves `profileUpdate(values)` with Better Auth's
 * `authClient.updateUser`. On the server, `profile-plugin.ts` checks every
 * `/update-user` request against the same rules before Better Auth saves it,
 * so a request that skips the form is refused too (400 with
 * `INVALID_PROFILE_NAME` or `INVALID_AVATAR_URL`). Better Auth refreshes the
 * session store after the update, so the header shows the new name and
 * avatar at once; the form also refreshes the server-rendered pages, such as
 * the dashboard's profile card.
 */

/** The longest display name, in characters, after trimming. */
export const PROFILE_NAME_MAX_LENGTH = 80;

/** The longest avatar URL, in characters. */
export const AVATAR_URL_MAX_LENGTH = 2048;

/** Error codes the server answers with when a profile update breaks a rule. */
export const INVALID_PROFILE_NAME = "INVALID_PROFILE_NAME";
export const INVALID_AVATAR_URL = "INVALID_AVATAR_URL";

/** What the profile form edits, as typed. */
export type ProfileValues = {
  name: string;
  /** An avatar image URL, or empty for none. */
  image: string;
};

export type ProfileErrors = Partial<Record<keyof ProfileValues, string>>;

/** A display name: 1 to `PROFILE_NAME_MAX_LENGTH` characters once trimmed. */
export function validateProfileName(name: string): string | undefined {
  const trimmed = name.trim();
  if (!trimmed) return "Enter your name.";
  if ([...trimmed].length > PROFILE_NAME_MAX_LENGTH) {
    return `Use at most ${PROFILE_NAME_MAX_LENGTH} characters.`;
  }
  return undefined;
}

/**
 * An avatar URL: optional; when set, an absolute `https:` URL of at most
 * `AVATAR_URL_MAX_LENGTH` characters, without a user name or password in it.
 * Plain `http:` is refused so the image never loads over an insecure
 * connection, and other schemes (`javascript:`, `data:`) never reach an
 * `<img src>`.
 */
export function validateAvatarUrl(url: string): string | undefined {
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > AVATAR_URL_MAX_LENGTH) {
    return `Use a link of at most ${AVATAR_URL_MAX_LENGTH} characters.`;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return "Enter a full link, like https://example.com/me.png.";
  }
  if (parsed.protocol !== "https:") {
    return "Use a link that starts with https://.";
  }
  if (parsed.username || parsed.password) {
    return "Use a link without a user name or password in it.";
  }
  return undefined;
}

/** Field name to error message; an empty object means the values are valid. */
export function validateProfile(values: ProfileValues): ProfileErrors {
  const errors: ProfileErrors = {};
  const name = validateProfileName(values.name);
  if (name) errors.name = name;
  const image = validateAvatarUrl(values.image);
  if (image) errors.image = image;
  return errors;
}

/**
 * The body to send to Better Auth's update-user API: the trimmed name, and
 * the trimmed avatar URL or `null` to remove it. Call it on valid values.
 */
export function profileUpdate(values: ProfileValues): {
  name: string;
  image: string | null;
} {
  const image = values.image.trim();
  return { name: values.name.trim(), image: image || null };
}

type ProfileError = {
  code?: string | null;
  message?: string | null;
  status?: number;
};

/** What the form shows for a failed `/update-user` request. */
export function profileErrorMessage(
  error: ProfileError | null | undefined,
): string {
  if (error?.status === 429) {
    return "Too many attempts. Wait a moment and try again.";
  }
  if (error?.status === 401) {
    return "Your session has ended. Sign in again to save your profile.";
  }
  if (
    (error?.code === INVALID_PROFILE_NAME ||
      error?.code === INVALID_AVATAR_URL) &&
    error.message
  ) {
    return error.message;
  }
  return "Something went wrong. Please try again.";
}
