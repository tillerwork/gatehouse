import "server-only";
import { z } from "zod";
import { mailProviders } from "@/lib/mail/types";

/**
 * The single, validated source of environment variables for server code.
 * Read secrets through `env`, never through `process.env` directly, so a
 * missing or malformed value fails fast with a readable message.
 */

const SECRET_HINT = "generate one with: openssl rand -base64 32";

/** OAuth providers whose client id and secret must be set together. */
export const oauthProviders = {
  github: { id: "GITHUB_CLIENT_ID", secret: "GITHUB_CLIENT_SECRET" },
  google: { id: "GOOGLE_CLIENT_ID", secret: "GOOGLE_CLIENT_SECRET" },
} as const;

export type OAuthProvider = keyof typeof oauthProviders;

const required = (what: string) => (issue: { input?: unknown }) =>
  issue.input === undefined ? "is required" : what;

/**
 * Returns `entry` as an origin (`https://app.example.com`) if it is an
 * http(s) URL with nothing but a scheme, host and optional port (a trailing
 * slash is fine), or `undefined` if it is anything else.
 */
function asOrigin(entry: string): string | undefined {
  let url: URL;
  try {
    url = new URL(entry);
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  // `new URL` accepts some hosts that are not real ones, such as `*.x.com`.
  const validHost = /^(?:[a-z0-9-]+(?:\.[a-z0-9-]+)*|\[[0-9a-f:.]+\])$/;
  if (!validHost.test(url.hostname)) return undefined;
  return url.origin === entry.replace(/\/$/, "") ? url.origin : undefined;
}

/**
 * A comma-separated list of origins, parsed to an array. Blank entries are
 * skipped; anything that is not a plain http(s) origin (a path, a wildcard,
 * credentials, another scheme) is an error, so a typo cannot quietly trust
 * the wrong site.
 */
const originList = z
  .string()
  .optional()
  .transform((value, ctx) => {
    const origins: string[] = [];
    for (const raw of (value ?? "").split(",")) {
      const entry = raw.trim();
      if (entry === "") continue;
      const origin = asOrigin(entry);
      if (origin === undefined) {
        ctx.addIssue({
          code: "custom",
          message: `"${entry}" is not an origin; use scheme and host only, e.g. https://app.example.com`,
        });
        return z.NEVER;
      }
      if (!origins.includes(origin)) origins.push(origin);
    }
    return origins;
  });

export const envSchema = z
  .object({
    BETTER_AUTH_URL: z.url({
      protocol: /^https?$/,
      error: required("must be an http(s) URL, e.g. http://localhost:3000"),
    }),
    BETTER_AUTH_SECRET: z
      .string({ error: required("must be a string") })
      .min(32, {
        error: `must be at least 32 characters (${SECRET_HINT})`,
      }),
    BETTER_AUTH_TRUSTED_ORIGINS: originList,
    DATABASE_URL: z.string({ error: required("must be a string") }),
    GITHUB_CLIENT_ID: z.string().optional(),
    GITHUB_CLIENT_SECRET: z.string().optional(),
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    MAIL_PROVIDER: z
      .enum(mailProviders, {
        error: `must be one of: ${mailProviders.join(", ")}`,
      })
      .default("console"),
    E2E_TEST_ENDPOINTS: z
      .enum(["true", "false"], { error: 'must be "true" or "false"' })
      .default("false")
      .transform((value) => value === "true"),
    BREACHED_PASSWORD_CHECK: z
      .enum(["true", "false"], { error: 'must be "true" or "false"' })
      .default("true")
      .transform((value) => value === "true"),
  })
  .superRefine((values, ctx) => {
    for (const [name, keys] of Object.entries(oauthProviders)) {
      const hasId = values[keys.id] !== undefined;
      const hasSecret = values[keys.secret] !== undefined;
      if (hasId === hasSecret) continue;
      const missing = hasId ? keys.secret : keys.id;
      const present = hasId ? keys.id : keys.secret;
      ctx.addIssue({
        code: "custom",
        path: [missing],
        message: `is required because ${present} is set (${name} OAuth needs both, or neither)`,
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export const envKeys = Object.keys(envSchema.shape) as (keyof Env)[];

export class EnvError extends Error {
  constructor(readonly problems: string[]) {
    super(
      [
        "Invalid environment variables:",
        ...problems.map((problem) => `  - ${problem}`),
        "Compare your .env.local with .env.example.",
      ].join("\n"),
    );
    this.name = "EnvError";
  }
}

/**
 * Validates a source of environment variables (defaults to `process.env`).
 * Blank values count as unset, so an empty line copied from `.env.example`
 * behaves like a missing variable. Throws `EnvError` listing every problem.
 */
export function parseEnv(
  source: Record<string, string | undefined> = process.env,
): Env {
  const input: Record<string, string | undefined> = {};
  for (const key of envKeys) {
    const value = source[key];
    input[key] = value === undefined || value.trim() === "" ? undefined : value;
  }

  const result = envSchema.safeParse(input);
  if (result.success) return result.data;

  throw new EnvError(
    result.error.issues.map((issue) => {
      const key = issue.path.join(".") || "(env)";
      return `${key}: ${issue.message}`;
    }),
  );
}

/** Returns the providers that have both a client id and a client secret. */
export function configuredOAuthProviders(values: Env): OAuthProvider[] {
  return (Object.keys(oauthProviders) as OAuthProvider[]).filter(
    (name) => values[oauthProviders[name].id] !== undefined,
  );
}

export const env: Env = parseEnv();
