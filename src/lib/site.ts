export const siteConfig = {
  name: "Gatehouse",
  description:
    "A Next.js starter with complete Better Auth setup: OAuth, email/password, 2FA, organizations and roles.",
  repo: "https://github.com/tillerwork/gatehouse",
} as const;

/** Joins a path onto a base URL without doubling or dropping slashes. */
export function absoluteUrl(path: string, base: string): string {
  const trimmedBase = base.replace(/\/+$/, "");
  const trimmedPath = path.replace(/^\/+/, "");
  return trimmedPath ? `${trimmedBase}/${trimmedPath}` : trimmedBase;
}
