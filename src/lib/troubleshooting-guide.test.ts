import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { magicLinkUnavailableEmail } from "./mail/templates";
import {
  MAGIC_LINK_ERROR_PATH,
  MAGIC_LINK_TOKEN_TTL_SECONDS,
  MAGIC_LINK_TWO_FACTOR_REQUIRED,
  magicLinkErrorMessage,
} from "./magic-link";
import { authRateLimitRules } from "./rate-limit";
import { siteConfig } from "./site";

// Keeps docs/troubleshooting.md in step with the code: a renamed variable,
// script, file, page or error code should fail here instead of leaving the
// guide giving advice that no longer works.

const root = join(__dirname, "..", "..");
const guidePath = join(root, "docs", "troubleshooting.md");
const guide = readFileSync(guidePath, "utf8");
// Line breaks inside a sentence are only formatting.
const guideText = guide.replace(/\s+/g, " ");

/** Everything written in `backticks` in the guide, including code blocks. */
function codeSpans(): string[] {
  const inline = [...guide.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);
  const blocks = [...guide.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].map(
    (m) => m[1],
  );
  return [...inline, ...blocks];
}

/** Variable names in .env.example (lines like `NAME=value`). */
function exampleVariables(): Set<string> {
  const example = readFileSync(join(root, ".env.example"), "utf8");
  return new Set(
    [...example.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]),
  );
}

/** Relative link targets in a markdown file, without their #anchor. */
function relativeLinks(markdown: string): string[] {
  return [...markdown.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1])
    .filter((target) => !/^(?:[a-z]+:|#)/.test(target))
    .map((target) => target.split("#")[0]);
}

/** The app's page routes, such as `/settings/security`, from `src/app`. */
function pageRoutes(): Set<string> {
  const appDir = join(root, "src", "app");
  const routes = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name === "page.tsx") {
        const segments = relative(appDir, dirname(path))
          .split(sep)
          // Route groups such as `(auth)` are not part of the URL.
          .filter((segment) => segment && !/^\(.*\)$/.test(segment));
        routes.add(`/${segments.join("/")}`);
      }
    }
  };
  walk(appDir);
  return routes;
}

/**
 * Error codes the guide names that Better Auth answers with. They are not
 * exported by Better Auth, so each one must be asserted by the app's own
 * HTTP tests (`src/lib/auth.*.test.ts`), which prove the app really answers
 * with it.
 */
const BETTER_AUTH_ERROR_CODES = [
  "INVALID_ORIGIN",
  "MISSING_OR_NULL_ORIGIN",
  "INVALID_CALLBACK_URL",
];

/** Error codes the app defines itself, with their value in the code. */
const APP_ERROR_CODES: Record<string, string> = {
  TWO_FACTOR_REQUIRED: MAGIC_LINK_TWO_FACTOR_REQUIRED,
};

/** Upper-case names that are neither in .env.example nor error codes. */
const OTHER_UPPER_CASE_NAMES = new Set(["NODE_ENV", "DELETE", "FROM"]);

describe("docs/troubleshooting.md", () => {
  it("covers every problem the issue asks for", () => {
    const headings = [...guide.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    for (const topic of [
      /environment variables/i,
      /redirect URI/i,
      /403/,
      /429/,
      /emails do not arrive/i,
      /session cookie/i,
      /migrations/i,
      /two-factor/i,
    ]) {
      expect(
        headings.some((heading) => topic.test(heading)),
        `no section for ${topic}`,
      ).toBe(true);
    }
  });

  it("names only environment variables that exist", () => {
    const variables = exampleVariables();
    const upperCase = codeSpans().flatMap((span) =>
      [...span.matchAll(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g)].map((m) => m[0]),
    );
    expect(upperCase.length).toBeGreaterThan(0);
    for (const name of upperCase) {
      const known =
        variables.has(name) ||
        OTHER_UPPER_CASE_NAMES.has(name) ||
        BETTER_AUTH_ERROR_CODES.includes(name) ||
        name in APP_ERROR_CODES;
      expect(known, `${name} is not in .env.example or a known code`).toBe(
        true,
      );
    }
  });

  it("names error codes the app really answers with", () => {
    const authTests = readdirSync(join(root, "src", "lib"))
      .filter((file) => /^auth\..+\.test\.ts$/.test(file))
      .map((file) => readFileSync(join(root, "src", "lib", file), "utf8"))
      .join("\n");
    for (const code of BETTER_AUTH_ERROR_CODES) {
      expect(guide).toContain(`\`${code}\``);
      expect(authTests, `no auth test asserts ${code}`).toContain(`"${code}"`);
    }
    for (const [name, value] of Object.entries(APP_ERROR_CODES)) {
      expect(guide).toContain(`\`${name}\``);
      expect(value).toBe(name);
    }
  });

  it("uses only package.json scripts", () => {
    const pkg = JSON.parse(
      readFileSync(join(root, "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    const builtIn = new Set(["install", "add", "exec"]);
    const used = codeSpans().flatMap((span) =>
      [...span.matchAll(/\bpnpm ([a-z][a-z:-]*)/g)].map((m) => m[1]),
    );
    expect(used).toContain("db:migrate");
    for (const script of used) {
      if (builtIn.has(script)) continue;
      expect(pkg.scripts, `pnpm ${script} is not a script`).toHaveProperty([
        script,
      ]);
    }
  });

  it("mentions only files and folders that exist", () => {
    const paths = codeSpans().filter((span) =>
      /^(?:src|docs|e2e|scripts)\/[\w./[\]-]+$|^\.env\.example$/.test(span),
    );
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      expect(existsSync(join(root, path)), `${path} does not exist`).toBe(true);
    }
  });

  it("links only to files that exist", () => {
    for (const target of relativeLinks(guide)) {
      const file = resolve(dirname(guidePath), target);
      expect(existsSync(file), `broken link: ${target}`).toBe(true);
    }
  });

  it("names only pages the app has", () => {
    const routes = pageRoutes();
    const pages = codeSpans().filter((span) =>
      /^\/(?!api\/)[a-z][a-z-]*(?:\/[a-z-]+)*$/.test(span),
    );
    expect(pages.length).toBeGreaterThan(0);
    for (const page of pages) {
      expect(routes.has(page), `${page} is not a page`).toBe(true);
    }
  });

  it("names the rate-limit table and limits as the code has them", () => {
    const schema = readFileSync(
      join(root, "src", "lib", "db", "schema", "auth.ts"),
      "utf8",
    );
    expect(schema).toContain('pgTable("rate_limit"');
    expect(guide).toContain("DELETE FROM rate_limit;");
    expect(authRateLimitRules["/sign-in/email"]).toEqual({
      window: 60,
      max: 5,
    });
    expect(guideText).toContain("5 password sign-ins a minute");
    expect(authRateLimitRules["/sign-in/magic-link"]).toEqual({
      window: 10 * 60,
      max: 3,
    });
    expect(guideText).toContain("3 sign-in links per 10 minutes");
  });

  it("quotes the console mailer's log line", () => {
    const consoleMailer = readFileSync(
      join(root, "src", "lib", "mail", "console.ts"),
      "utf8",
    );
    expect(consoleMailer).toContain("`[mail] to=${message.to}");
    expect(guide).toContain("`[mail] to=`");
  });

  it("quotes the sign-in link messages users see", () => {
    const failed = (error: string) =>
      magicLinkErrorMessage(
        `${MAGIC_LINK_ERROR_PATH.split("?")[1]}&error=${error}`,
      );

    expect(guideText).toContain(failed(MAGIC_LINK_TWO_FACTOR_REQUIRED));
    expect(failed("INVALID_TOKEN")).toContain(
      "has expired or was already used",
    );
    expect(guideText).toContain("has expired or was already used");
    expect(MAGIC_LINK_TOKEN_TTL_SECONDS).toBe(10 * 60);
    expect(guideText).toContain("for 10 minutes");

    const { subject } = magicLinkUnavailableEmail({
      to: "user@example.com",
      name: "",
      appName: siteConfig.name,
      signInUrl: "http://localhost:3000/sign-in",
    });
    expect(guideText).toContain(`titled "${subject}"`);
  });
});

describe("links to the troubleshooting guide", () => {
  it("is linked from the README", () => {
    const readme = readFileSync(join(root, "README.md"), "utf8");
    expect(readme).toContain("](./docs/troubleshooting.md)");
  });

  it("is linked from the setup guide", () => {
    const setup = readFileSync(join(root, "docs", "setup.md"), "utf8");
    expect(setup).toContain("](./troubleshooting.md)");
  });
});
