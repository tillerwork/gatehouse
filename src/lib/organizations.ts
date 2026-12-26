/**
 * Shared pieces of organizations (multi-tenant basics). Pure and free of
 * server-only imports, so the settings page, the header switcher and the
 * auth server all use them.
 *
 * The flow:
 * 1. A signed-in user creates an organization in `/settings/organizations`
 *    with a name and a slug (`authClient.organization.create`). Better Auth
 *    saves it, makes the creator its first member with the `owner` role and
 *    sets it as the session's active organization.
 * 2. Slugs are unique across the app: Better Auth refuses a slug that is
 *    taken (`ORGANIZATION_ALREADY_EXISTS`), and the `organization.slug`
 *    column has a unique index, so two requests racing for one slug cannot
 *    both win. `organization-plugin.ts` also refuses a name or slug that
 *    breaks the rules below, so a direct API call cannot skip them.
 * 3. The active organization is stored on the session row
 *    (`session.activeOrganizationId`), so each device works in one
 *    organization at a time. The header switcher and the settings page
 *    change it with `authClient.organization.setActive`; Better Auth only
 *    lets a user make an organization active if they are a member of it.
 */

/** Where organizations are listed, created and switched. */
export const ORGANIZATIONS_SETTINGS_PATH = "/settings/organizations";

/** The role Better Auth gives whoever creates an organization. */
export const ORGANIZATION_CREATOR_ROLE = "owner";

/** Longest organization name, in characters. */
export const ORGANIZATION_NAME_MAX_LENGTH = 64;

/** Shortest and longest slug, in characters. */
export const ORGANIZATION_SLUG_MIN_LENGTH = 2;
export const ORGANIZATION_SLUG_MAX_LENGTH = 48;

/**
 * Lower-case letters and digits in groups joined by single hyphens, such as
 * `acme` or `acme-labs-2`: safe in a URL path without escaping.
 */
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The error code the server answers with for a name or slug it refuses. */
export const INVALID_ORGANIZATION = "INVALID_ORGANIZATION";

export type NewOrganizationValues = { name: string; slug: string };

export type OrganizationFieldErrors = Partial<
  Record<keyof NewOrganizationValues, string>
>;

/**
 * A slug suggested from a name: "Acme Labs, Inc." becomes `acme-labs-inc`.
 * Accents are dropped, anything else that is not a letter or digit becomes
 * a hyphen, and the result is cut to the maximum length.
 */
export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, ORGANIZATION_SLUG_MAX_LENGTH)
    .replace(/-+$/, "");
}

export function validateOrganizationName(name: string): string | undefined {
  const trimmed = name.trim();
  if (!trimmed) return "Enter a name for the organization.";
  if (trimmed.length > ORGANIZATION_NAME_MAX_LENGTH) {
    return `Use at most ${ORGANIZATION_NAME_MAX_LENGTH} characters.`;
  }
  return undefined;
}

export function validateOrganizationSlug(slug: string): string | undefined {
  if (!slug) return "Enter a slug for the organization.";
  if (
    slug.length < ORGANIZATION_SLUG_MIN_LENGTH ||
    slug.length > ORGANIZATION_SLUG_MAX_LENGTH
  ) {
    return `Use ${ORGANIZATION_SLUG_MIN_LENGTH} to ${ORGANIZATION_SLUG_MAX_LENGTH} characters.`;
  }
  if (!SLUG_PATTERN.test(slug)) {
    return "Use lower-case letters, digits and single hyphens, like acme-labs.";
  }
  return undefined;
}

/** Checks a new organization before it is sent; the server checks again. */
export function validateNewOrganization(
  values: NewOrganizationValues,
): OrganizationFieldErrors {
  const errors: OrganizationFieldErrors = {};
  const name = validateOrganizationName(values.name);
  if (name) errors.name = name;
  const slug = validateOrganizationSlug(values.slug);
  if (slug) errors.slug = slug;
  return errors;
}

/** One organization the signed-in user belongs to, as the UI shows it. */
export type OrganizationSummary = {
  id: string;
  name: string;
  slug: string;
};

/**
 * The organization with `activeId` among `organizations`, or `null` when no
 * organization is active or the active one is not in the list (for example
 * after the user left it).
 */
export function activeOrganization<T extends OrganizationSummary>(
  organizations: readonly T[],
  activeId: string | null | undefined,
): T | null {
  if (!activeId) return null;
  return organizations.find((org) => org.id === activeId) ?? null;
}

type AuthClientError = {
  message?: string | null;
  status?: number;
  code?: string | null;
};

const ORGANIZATION_ERROR_MESSAGES: Record<string, string> = {
  ORGANIZATION_ALREADY_EXISTS:
    "That slug is already taken. Choose another one.",
  ORGANIZATION_SLUG_ALREADY_TAKEN:
    "That slug is already taken. Choose another one.",
  USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION:
    "You are not a member of that organization.",
  ORGANIZATION_NOT_FOUND: "That organization no longer exists.",
};

/** True when the server refused the slug because another org has it. */
export function isSlugTaken(error: AuthClientError | null | undefined) {
  return (
    error?.code === "ORGANIZATION_ALREADY_EXISTS" ||
    error?.code === "ORGANIZATION_SLUG_ALREADY_TAKEN"
  );
}

/** Turns an error from an organization call into a message for the UI. */
export function organizationErrorMessage(
  error: AuthClientError | null | undefined,
): string {
  if (error?.status === 429) {
    return "Too many attempts. Wait a moment and try again.";
  }
  const known = error?.code
    ? ORGANIZATION_ERROR_MESSAGES[error.code]
    : undefined;
  if (known) return known;
  if (error?.code === INVALID_ORGANIZATION && error.message?.trim()) {
    return error.message.trim();
  }
  return "Something went wrong. Please try again.";
}
