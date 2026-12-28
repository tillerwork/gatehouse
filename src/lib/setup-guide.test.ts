import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { socialProviderLabels } from "./social-providers";

// Keeps docs/setup.md in step with the code: a new env var, a renamed file
// or a moved auth route should fail here instead of leaving the guide wrong.

const root = join(__dirname, "..", "..");
const guidePath = join(root, "docs", "setup.md");
const guide = readFileSync(guidePath, "utf8");

/** Variable names in .env.example (lines like `NAME=value`). */
function exampleVariables(): string[] {
  const example = readFileSync(join(root, ".env.example"), "utf8");
  return [...example.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]);
}

/** Relative link targets in a markdown file, without their #anchor. */
function relativeLinks(markdown: string): string[] {
  return [...markdown.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1])
    .filter((target) => !/^(?:[a-z]+:|#)/.test(target))
    .map((target) => target.split("#")[0]);
}

describe("docs/setup.md", () => {
  it("has a table row for every variable in .env.example", () => {
    const variables = exampleVariables();
    expect(variables.length).toBeGreaterThan(0);
    for (const name of variables) {
      expect(guide, `${name} is missing from the table`).toMatch(
        new RegExp(`^\\| \`${name}\` +\\|`, "m"),
      );
    }
  });

  it("gives the callback URL of every OAuth provider the app offers", () => {
    // Better Auth serves OAuth callbacks under the auth route's base path.
    expect(existsSync(join(root, "src/app/api/auth/[...all]/route.ts"))).toBe(
      true,
    );
    for (const provider of Object.keys(socialProviderLabels)) {
      expect(guide).toContain(
        `http://localhost:3000/api/auth/callback/${provider}`,
      );
      expect(guide).toContain(
        `<BETTER_AUTH_URL>/api/auth/callback/${provider}`,
      );
    }
  });

  it("migrates over Neon's direct connection, not the pooled one", () => {
    expect(guide).toContain(
      'DATABASE_URL="$DATABASE_URL_UNPOOLED" pnpm db:migrate && pnpm build',
    );
  });

  it("installs the way CI does", () => {
    const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
    const install = "pnpm install --no-frozen-lockfile";
    expect(ci).toContain(install);
    expect(guide).toContain(install);
  });

  it("links only to files that exist", () => {
    for (const target of relativeLinks(guide)) {
      const file = resolve(dirname(guidePath), target);
      expect(existsSync(file), `broken link: ${target}`).toBe(true);
    }
  });
});

describe("README", () => {
  it("links to the setup guide", () => {
    const readme = readFileSync(join(root, "README.md"), "utf8");
    expect(readme).toContain("](./docs/setup.md)");
  });
});
