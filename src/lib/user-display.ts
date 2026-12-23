/** The fields of a user that the header shows. */
export type DisplayUser = {
  name?: string | null;
  email: string;
  image?: string | null;
};

/**
 * The label for a signed-in user: their name, or their email when the name
 * is empty (email sign-up and some OAuth accounts can leave it blank).
 */
export function displayName(user: DisplayUser): string {
  return user.name?.trim() || user.email;
}

/**
 * Up to two letters for the avatar fallback: the first letters of the first
 * and last words of the name ("Ada Lovelace" -> "AL"), the first letter of a
 * one-word name, or the first letter of the email. Never empty.
 */
export function initials(user: DisplayUser): string {
  const words = (user.name ?? "")
    .trim()
    .split(/\s+/)
    .filter((word) => /\p{L}|\p{N}/u.test(word));
  const letters =
    words.length > 1
      ? [words[0], words[words.length - 1]].map(firstLetter)
      : words.length === 1
        ? [firstLetter(words[0])]
        : [firstLetter(user.email)];
  return letters.join("").toUpperCase() || "?";
}

/** The first letter or digit of a word, keeping multi-code-unit letters whole. */
function firstLetter(word: string): string {
  return word.match(/[\p{L}\p{N}]/u)?.[0] ?? "";
}

/**
 * The avatar URL to show, or `null` when there is none. Only `https:` (and
 * `http:` for local development) URLs are used, so a stored `javascript:` or
 * `data:` value never ends up in an `<img src>`.
 */
export function avatarUrl(user: DisplayUser): string | null {
  const image = user.image?.trim();
  if (!image) return null;
  try {
    const { protocol } = new URL(image);
    return protocol === "https:" || protocol === "http:" ? image : null;
  } catch {
    return null;
  }
}
