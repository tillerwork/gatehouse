/**
 * Password length rules for email/password accounts. The server enforces
 * them through Better Auth (`emailAndPassword` in `auth.ts`); this module has
 * no server-only imports so forms can show and pre-check the same limits.
 *
 * 12 characters is the floor; 128 caps the work an attacker can force on the
 * password hasher with a huge input.
 */
export const passwordPolicy = {
  minLength: 12,
  maxLength: 128,
} as const;
