import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const validEnv = {
  BETTER_AUTH_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: "a".repeat(32),
  DATABASE_URL: "postgres://postgres:postgres@localhost:5432/gatehouse",
};

async function loadEnvModule() {
  vi.resetModules();
  return import("./env");
}

function stubEnv(values: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
}

function problemsOf(fn: () => unknown): string[] {
  try {
    fn();
  } catch (error) {
    return (error as { problems: string[] }).problems;
  }
  throw new Error("expected parseEnv to throw");
}

beforeEach(() => {
  stubEnv({
    ...validEnv,
    GITHUB_CLIENT_ID: undefined,
    GITHUB_CLIENT_SECRET: undefined,
    GOOGLE_CLIENT_ID: undefined,
    GOOGLE_CLIENT_SECRET: undefined,
    MAIL_PROVIDER: undefined,
    BETTER_AUTH_TRUSTED_ORIGINS: undefined,
    E2E_TEST_ENDPOINTS: undefined,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("parseEnv", () => {
  it("accepts a valid env without OAuth providers", async () => {
    const { parseEnv, configuredOAuthProviders } = await loadEnvModule();
    const parsed = parseEnv(validEnv);
    expect(parsed).toMatchObject(validEnv);
    expect(parsed.GITHUB_CLIENT_ID).toBeUndefined();
    expect(configuredOAuthProviders(parsed)).toEqual([]);
  });

  it("accepts fully configured OAuth providers", async () => {
    const { parseEnv, configuredOAuthProviders } = await loadEnvModule();
    const parsed = parseEnv({
      ...validEnv,
      GITHUB_CLIENT_ID: "gh-id",
      GITHUB_CLIENT_SECRET: "gh-secret",
      GOOGLE_CLIENT_ID: "google-id",
      GOOGLE_CLIENT_SECRET: "google-secret",
    });
    expect(configuredOAuthProviders(parsed)).toEqual(["github", "google"]);
  });

  it("fails when the secret is missing", async () => {
    const { parseEnv, EnvError } = await loadEnvModule();
    const source = { ...validEnv, BETTER_AUTH_SECRET: undefined };
    expect(() => parseEnv(source)).toThrow(EnvError);
    expect(problemsOf(() => parseEnv(source))).toEqual([
      "BETTER_AUTH_SECRET: is required",
    ]);
  });

  it("treats a blank secret as missing", async () => {
    const { parseEnv } = await loadEnvModule();
    expect(
      problemsOf(() => parseEnv({ ...validEnv, BETTER_AUTH_SECRET: "  " })),
    ).toEqual(["BETTER_AUTH_SECRET: is required"]);
  });

  it("fails when the secret is shorter than 32 characters", async () => {
    const { parseEnv } = await loadEnvModule();
    const source = { ...validEnv, BETTER_AUTH_SECRET: "a".repeat(31) };
    expect(() => parseEnv(source)).toThrow(
      "BETTER_AUTH_SECRET: must be at least 32 characters",
    );
  });

  it("fails when BETTER_AUTH_URL is not an http(s) URL", async () => {
    const { parseEnv } = await loadEnvModule();
    for (const url of ["localhost:3000", "not a url", "ftp://example.com"]) {
      expect(() => parseEnv({ ...validEnv, BETTER_AUTH_URL: url })).toThrow(
        "BETTER_AUTH_URL: must be an http(s) URL",
      );
    }
  });

  it("fails when DATABASE_URL is missing", async () => {
    const { parseEnv } = await loadEnvModule();
    expect(
      problemsOf(() => parseEnv({ ...validEnv, DATABASE_URL: "" })),
    ).toEqual(["DATABASE_URL: is required"]);
  });

  it("fails when a provider has only a client id", async () => {
    const { parseEnv } = await loadEnvModule();
    expect(
      problemsOf(() => parseEnv({ ...validEnv, GITHUB_CLIENT_ID: "gh-id" })),
    ).toEqual([
      "GITHUB_CLIENT_SECRET: is required because GITHUB_CLIENT_ID is set (github OAuth needs both, or neither)",
    ]);
  });

  it("fails when a provider has only a client secret", async () => {
    const { parseEnv } = await loadEnvModule();
    expect(
      problemsOf(() =>
        parseEnv({ ...validEnv, GOOGLE_CLIENT_SECRET: "google-secret" }),
      ),
    ).toEqual([
      "GOOGLE_CLIENT_ID: is required because GOOGLE_CLIENT_SECRET is set (google OAuth needs both, or neither)",
    ]);
  });

  it("defaults MAIL_PROVIDER to console", async () => {
    const { parseEnv } = await loadEnvModule();
    expect(parseEnv(validEnv).MAIL_PROVIDER).toBe("console");
    expect(parseEnv({ ...validEnv, MAIL_PROVIDER: " " }).MAIL_PROVIDER).toBe(
      "console",
    );
  });

  it("accepts the memory mail provider", async () => {
    const { parseEnv } = await loadEnvModule();
    expect(
      parseEnv({ ...validEnv, MAIL_PROVIDER: "memory" }).MAIL_PROVIDER,
    ).toBe("memory");
  });

  it("fails on an unknown MAIL_PROVIDER", async () => {
    const { parseEnv } = await loadEnvModule();
    expect(
      problemsOf(() => parseEnv({ ...validEnv, MAIL_PROVIDER: "smtp" })),
    ).toEqual(["MAIL_PROVIDER: must be one of: console, memory"]);
  });

  it("turns E2E_TEST_ENDPOINTS off unless it is exactly true", async () => {
    const { parseEnv } = await loadEnvModule();
    expect(parseEnv(validEnv).E2E_TEST_ENDPOINTS).toBe(false);
    expect(
      parseEnv({ ...validEnv, E2E_TEST_ENDPOINTS: " " }).E2E_TEST_ENDPOINTS,
    ).toBe(false);
    expect(
      parseEnv({ ...validEnv, E2E_TEST_ENDPOINTS: "false" }).E2E_TEST_ENDPOINTS,
    ).toBe(false);
    expect(
      parseEnv({ ...validEnv, E2E_TEST_ENDPOINTS: "true" }).E2E_TEST_ENDPOINTS,
    ).toBe(true);
  });

  it("fails on any other E2E_TEST_ENDPOINTS value", async () => {
    const { parseEnv } = await loadEnvModule();
    for (const value of ["1", "yes", "TRUE"]) {
      expect(
        problemsOf(() => parseEnv({ ...validEnv, E2E_TEST_ENDPOINTS: value })),
      ).toEqual(['E2E_TEST_ENDPOINTS: must be "true" or "false"']);
    }
  });

  it("keeps BREACHED_PASSWORD_CHECK on unless it is exactly false", async () => {
    const { parseEnv } = await loadEnvModule();
    expect(parseEnv(validEnv).BREACHED_PASSWORD_CHECK).toBe(true);
    expect(
      parseEnv({ ...validEnv, BREACHED_PASSWORD_CHECK: " " })
        .BREACHED_PASSWORD_CHECK,
    ).toBe(true);
    expect(
      parseEnv({ ...validEnv, BREACHED_PASSWORD_CHECK: "true" })
        .BREACHED_PASSWORD_CHECK,
    ).toBe(true);
    expect(
      parseEnv({ ...validEnv, BREACHED_PASSWORD_CHECK: "false" })
        .BREACHED_PASSWORD_CHECK,
    ).toBe(false);
  });

  it("fails on any other BREACHED_PASSWORD_CHECK value", async () => {
    const { parseEnv } = await loadEnvModule();
    for (const value of ["0", "no", "off", "FALSE"]) {
      expect(
        problemsOf(() =>
          parseEnv({ ...validEnv, BREACHED_PASSWORD_CHECK: value }),
        ),
      ).toEqual(['BREACHED_PASSWORD_CHECK: must be "true" or "false"']);
    }
  });

  it("defaults BETTER_AUTH_TRUSTED_ORIGINS to no extra origins", async () => {
    const { parseEnv } = await loadEnvModule();
    expect(parseEnv(validEnv).BETTER_AUTH_TRUSTED_ORIGINS).toEqual([]);
    expect(
      parseEnv({ ...validEnv, BETTER_AUTH_TRUSTED_ORIGINS: " " })
        .BETTER_AUTH_TRUSTED_ORIGINS,
    ).toEqual([]);
  });

  it("parses BETTER_AUTH_TRUSTED_ORIGINS as a list of origins", async () => {
    const { parseEnv } = await loadEnvModule();
    const parsed = parseEnv({
      ...validEnv,
      BETTER_AUTH_TRUSTED_ORIGINS:
        " https://admin.example.com, http://localhost:4000/ ,,https://admin.example.com",
    });
    expect(parsed.BETTER_AUTH_TRUSTED_ORIGINS).toEqual([
      "https://admin.example.com",
      "http://localhost:4000",
    ]);
  });

  it.each([
    "*",
    "*.example.com",
    "https://*.example.com",
    "https://example.com/path",
    "https://example.com?x=1",
    "https://example.com#top",
    "https://user:pw@example.com",
    "javascript:alert(1)",
    "ftp://example.com",
    "example.com",
  ])("refuses %s in BETTER_AUTH_TRUSTED_ORIGINS", async (entry) => {
    const { parseEnv } = await loadEnvModule();
    const problems = problemsOf(() =>
      parseEnv({
        ...validEnv,
        BETTER_AUTH_TRUSTED_ORIGINS: `https://ok.example.com,${entry}`,
      }),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(
      /^BETTER_AUTH_TRUSTED_ORIGINS: ".+" is not an origin/,
    );
  });

  it("lists every problem in one readable message", async () => {
    const { parseEnv } = await loadEnvModule();
    expect(() =>
      parseEnv({ BETTER_AUTH_URL: "http://localhost:3000" }),
    ).toThrowError(
      [
        "Invalid environment variables:",
        "  - BETTER_AUTH_SECRET: is required",
        "  - DATABASE_URL: is required",
        "Compare your .env.local with .env.example.",
      ].join("\n"),
    );
  });
});

describe("env", () => {
  it("is parsed from process.env on import", async () => {
    stubEnv({ GITHUB_CLIENT_ID: "gh-id", GITHUB_CLIENT_SECRET: "gh-secret" });
    const { env } = await loadEnvModule();
    expect(env.BETTER_AUTH_URL).toBe(validEnv.BETTER_AUTH_URL);
    expect(env.GITHUB_CLIENT_ID).toBe("gh-id");
  });

  it("fails fast on import when process.env is invalid", async () => {
    stubEnv({ BETTER_AUTH_SECRET: "too-short" });
    await expect(loadEnvModule()).rejects.toThrow(
      "BETTER_AUTH_SECRET: must be at least 32 characters",
    );
  });
});

describe("env files stay in sync with the schema", () => {
  const root = process.cwd();

  it(".env.example lists exactly the schema's variables", async () => {
    const { envKeys } = await loadEnvModule();
    const example = readFileSync(join(root, ".env.example"), "utf8");
    const keys = [...example.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map(
      (match) => match[1],
    );
    expect([...keys].sort()).toEqual([...envKeys].sort());
  });

  it("CI placeholders are known variables and pass validation", async () => {
    const { envKeys, parseEnv } = await loadEnvModule();
    const workflow = readFileSync(
      join(root, ".github/workflows/ci.yml"),
      "utf8",
    );
    const block = workflow.match(/^ {4}env:\n((?: {6}.*\n)+)/m)?.[1] ?? "";
    const placeholders = Object.fromEntries(
      [...block.matchAll(/^ {6}([A-Z][A-Z0-9_]*): (.*)$/gm)].map((match) => [
        match[1],
        match[2].trim(),
      ]),
    );
    expect(Object.keys(placeholders).length).toBeGreaterThan(0);
    for (const key of Object.keys(placeholders)) {
      expect(envKeys).toContain(key);
    }
    expect(() => parseEnv(placeholders)).not.toThrow();
  });
});
