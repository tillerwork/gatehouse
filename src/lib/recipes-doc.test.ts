import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Keeps docs/recipes.md in step with the code: a renamed file, a moved
// helper or a dropped export should fail here instead of leaving a recipe
// that no longer works.

const root = join(__dirname, "..", "..");
const docPath = join(root, "docs", "recipes.md");
const doc = readFileSync(docPath, "utf8");

/**
 * Every file name in the repo's code folders and at its root. Recipes name
 * files such as `actions.ts` that live in several route folders, so a bare
 * name only has to exist somewhere.
 */
const repoFileNames = new Set([
  ...readdirSync(root),
  ...["src", "e2e", "scripts"].flatMap((folder) =>
    readdirSync(join(root, folder), { recursive: true }).map((entry) =>
      basename(String(entry)),
    ),
  ),
]);

/** The doc without its fenced code blocks (examples may name new files). */
const prose = doc.replace(/^```[^\n]*\n[\s\S]*?^```$/gm, "");

/** The contents of the fenced `ts` and `tsx` code blocks. */
function codeBlocks(): string[] {
  return [...doc.matchAll(/^ *```tsx?\n([\s\S]*?)^ *```$/gm)].map((m) => m[1]);
}

/** Relative link targets in a markdown file, without their #anchor. */
function relativeLinks(markdown: string): string[] {
  return [...markdown.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1])
    .filter((target) => !/^(?:[a-z]+:|#)/.test(target))
    .map((target) => target.split("#")[0]);
}

/** Code spans that name a repo path, such as `src/proxy.ts`. */
function pathSpans(markdown: string): string[] {
  return [...markdown.matchAll(/`([^`\s]+)`/g)]
    .map((m) => m[1])
    .filter((span) =>
      /^(?:src|e2e|scripts|docs|\.github)\/[^*<>?]*$/.test(span),
    );
}

/** Code spans that are a bare file name, such as `auth-client.ts`. */
function fileNameSpans(markdown: string): string[] {
  return [...markdown.matchAll(/`([^`\s/<>]+\.(?:tsx?|md|ya?ml|sql))`/g)].map(
    (m) => m[1],
  );
}

/** `import { a, type B } from "@/x"` lines in the examples. */
function aliasImports(): { names: string[]; specifier: string }[] {
  return codeBlocks().flatMap((code) =>
    [
      ...code.matchAll(
        /^import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+"@\/([^"]+)";$/gm,
      ),
    ].map((m) => ({
      names: m[1]
        .split(",")
        .map((name) => name.trim().replace(/^type\s+/, ""))
        .filter(Boolean),
      specifier: m[2],
    })),
  );
}

/** The source file an `@/` import resolves to, or `undefined`. */
function resolveAlias(specifier: string): string | undefined {
  const base = join(root, "src", specifier);
  return [".ts", ".tsx", "/index.ts", "/index.tsx"]
    .map((ending) => base + ending)
    .find((file) => existsSync(file));
}

describe("docs/recipes.md", () => {
  it("links only to files that exist", () => {
    const links = relativeLinks(doc);
    expect(links.length).toBeGreaterThan(0);
    for (const target of links) {
      const file = resolve(dirname(docPath), target);
      expect(existsSync(file), `broken link: ${target}`).toBe(true);
    }
  });

  it("names only repo paths that exist", () => {
    const paths = pathSpans(prose);
    expect(paths).toContain("src/proxy.ts");
    for (const path of paths) {
      expect(existsSync(join(root, path)), `missing path: ${path}`).toBe(true);
    }
  });

  it("names only file names that exist", () => {
    const names = fileNameSpans(prose);
    expect(names).toContain("route-protection.test.ts");
    for (const name of names) {
      expect(repoFileNames.has(name), `missing file: ${name}`).toBe(true);
    }
  });

  it("imports only modules and exports that exist in its examples", () => {
    const imports = aliasImports();
    expect(imports.map((i) => i.specifier)).toContain("lib/session");
    for (const { names, specifier } of imports) {
      const file = resolveAlias(specifier);
      expect(file, `missing module: @/${specifier}`).toBeDefined();
      const source = readFileSync(file ?? "", "utf8");
      for (const name of names) {
        expect(source, `@/${specifier} does not export ${name}`).toMatch(
          new RegExp(
            `^export (?:async )?(?:function|const|class|type|interface) ${name}\\b`,
            "m",
          ),
        );
      }
    }
  });

  it("gives the Better Auth CLI command CLAUDE.md gives", () => {
    const command =
      "pnpm exec auth generate --config src/lib/auth.ts --output src/lib/db/schema/auth.ts --yes";
    expect(doc).toContain(command);
    expect(readFileSync(join(root, "CLAUDE.md"), "utf8")).toContain(command);
  });

  it("lists every module the CLI cannot load, and they still import server-only", () => {
    for (const file of [
      "src/lib/auth.ts",
      "src/lib/env.ts",
      "src/lib/db/index.ts",
      "src/lib/mail/index.ts",
    ]) {
      expect(prose).toContain(`\`${file}\``);
      expect(readFileSync(join(root, file), "utf8")).toMatch(
        /^import "server-only";$/m,
      );
    }
  });

  it("has the three recipes", () => {
    for (const heading of [
      "## Add a protected page",
      "## Add a server action that checks an organization permission",
      "## Add a Better Auth plugin",
    ]) {
      expect(doc).toContain(heading);
    }
  });
});

describe("links to the recipes", () => {
  it("from the README", () => {
    const readme = readFileSync(join(root, "README.md"), "utf8");
    expect(readme).toContain("](./docs/recipes.md)");
  });

  it("from the architecture overview", () => {
    const overview = readFileSync(
      join(root, "docs", "architecture.md"),
      "utf8",
    );
    expect(overview).toContain("](./recipes.md)");
  });
});
