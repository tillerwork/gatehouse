import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Keeps docs/architecture.md in step with the code: a renamed or moved file
// should fail here instead of leaving the overview pointing at nothing.

const root = join(__dirname, "..", "..");
const docPath = join(root, "docs", "architecture.md");
const doc = readFileSync(docPath, "utf8");

/** Folders a bare file name in the doc (such as `session.ts`) may live in. */
const bareNameFolders = [
  "",
  "src/lib",
  "src/lib/mail",
  "src/lib/db",
  "src/lib/db/migrations",
];

/** Relative link targets in a markdown file, without their #anchor. */
function relativeLinks(markdown: string): string[] {
  return [...markdown.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1])
    .filter((target) => !/^(?:[a-z]+:|#)/.test(target))
    .map((target) => target.split("#")[0]);
}

/** Code spans that name a repo path, such as `src/proxy.ts` or `e2e/`. */
function pathSpans(markdown: string): string[] {
  return [...markdown.matchAll(/`([^`\s]+)`/g)]
    .map((m) => m[1])
    .filter((span) =>
      /^(?:src|e2e|scripts|docs|\.github)\/[^*<>?]*$/.test(span),
    );
}

/** Code spans that are a bare file name, such as `two-factor.ts`. */
function fileNameSpans(markdown: string): string[] {
  return [...markdown.matchAll(/`([^`\s/]+\.(?:tsx?|md|ya?ml|sql))`/g)].map(
    (m) => m[1],
  );
}

describe("docs/architecture.md", () => {
  it("links only to files that exist", () => {
    const links = relativeLinks(doc);
    expect(links.length).toBeGreaterThan(0);
    for (const target of links) {
      const file = resolve(dirname(docPath), target);
      expect(existsSync(file), `broken link: ${target}`).toBe(true);
    }
  });

  it("names only repo paths that exist", () => {
    const paths = pathSpans(doc);
    expect(paths).toContain("src/proxy.ts");
    for (const path of paths) {
      expect(existsSync(join(root, path)), `missing path: ${path}`).toBe(true);
    }
  });

  it("names only file names that exist", () => {
    const names = fileNameSpans(doc);
    expect(names).toContain("session.ts");
    for (const name of names) {
      const found = bareNameFolders.some((folder) =>
        existsSync(join(root, folder, name)),
      );
      expect(found, `missing file: ${name}`).toBe(true);
    }
  });

  it("draws the request flow as one Mermaid diagram", () => {
    const diagrams = doc.match(/^```mermaid$/gm) ?? [];
    expect(diagrams).toHaveLength(1);
    expect(doc).toMatch(/```mermaid\nflowchart /);
  });

  it("covers the sections the overview promises", () => {
    for (const heading of [
      "## Request flow",
      "## Where sessions are checked",
      "## Plugins",
      "## The mailer",
      "## Rate-limit storage",
      "## Tests",
    ]) {
      expect(doc).toContain(heading);
    }
  });
});

describe("links to the architecture overview", () => {
  it("from the README", () => {
    const readme = readFileSync(join(root, "README.md"), "utf8");
    expect(readme).toContain("](./docs/architecture.md)");
  });

  it("from the setup guide", () => {
    const guide = readFileSync(join(root, "docs", "setup.md"), "utf8");
    expect(guide).toContain("](./architecture.md)");
  });
});
