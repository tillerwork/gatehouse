import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Keeps .github/workflows/ci.yml honest: branch protection waits for one check
// named `CI`, so renaming it or splitting the job would leave every PR stuck,
// and dropping a step would let untested code through.

const root = join(__dirname, "..", "..");
const workflow = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");

/** The lines of the `jobs:` block, up to the next top-level key. */
function jobsBlock(): string {
  const match = workflow.match(/^jobs:\n((?:(?: .*)?\n)+)/m);
  return match?.[1] ?? "";
}

/** Job ids: keys indented by two spaces inside `jobs:`. */
function jobIds(): string[] {
  return [...jobsBlock().matchAll(/^ {2}([A-Za-z0-9_-]+):/gm)].map((m) => m[1]);
}

/** Every `run:` command, in order. */
function runCommands(): string[] {
  return [...workflow.matchAll(/^ +(?:- )?run: (.+)$/gm)].map((m) =>
    m[1].trim(),
  );
}

/** The `with:` settings of the step that caches `path`. */
function cacheStep(path: string): string {
  const steps = workflow.split(/^ {6}- /m);
  const step = steps.find(
    (s) =>
      s.includes("uses: actions/cache@") &&
      new RegExp(`^ +path: ${path.replace(/[.$*{}]/g, "\\$&")}$`, "m").test(s),
  );
  expect(step, `no actions/cache step for ${path}`).toBeDefined();
  return step ?? "";
}

describe(".github/workflows/ci.yml", () => {
  it("is the workflow named CI", () => {
    expect(workflow).toMatch(/^name: CI$/m);
  });

  it("has exactly one job, and its check is named CI", () => {
    expect(jobIds()).toEqual(["ci"]);
    expect(jobsBlock()).toMatch(/^ {4}name: CI$/m);
  });

  it("runs every required step, in order", () => {
    const required = [
      "pnpm install --no-frozen-lockfile",
      "pnpm format:check",
      "pnpm lint",
      "pnpm typecheck",
      "pnpm test:coverage",
      "pnpm build",
      "pnpm db:migrate",
      "pnpm exec playwright install --with-deps chromium",
      "pnpm test:e2e",
    ];
    const commands = runCommands();
    const positions = required.map((command) => {
      const index = commands.indexOf(command);
      expect(index, `missing step: ${command}`).toBeGreaterThanOrEqual(0);
      return index;
    });
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it("restores the pnpm store before installing, keyed on the dependency files", () => {
    const step = cacheStep("${{ steps.pnpm-store.outputs.path }}");
    expect(step).toContain("hashFiles('package.json', 'pnpm-workspace.yaml')");
    expect(workflow).toContain("pnpm store path --silent");
    expect(workflow.indexOf("Cache the pnpm store")).toBeLessThan(
      workflow.indexOf("run: pnpm install"),
    );
  });

  it("restores .next/cache before the build, keyed on dependencies and sources", () => {
    const step = cacheStep(".next/cache");
    expect(step).toContain("hashFiles('package.json', 'pnpm-workspace.yaml')");
    expect(step).toContain("hashFiles('src/**'");
    expect(workflow.indexOf("Cache the Next.js build")).toBeLessThan(
      workflow.indexOf("run: pnpm build"),
    );
  });

  it("caches Playwright's browsers by version and skips the download on a hit", () => {
    const step = cacheStep("~/.cache/ms-playwright");
    expect(step).toContain("steps.playwright.outputs.version");
    expect(step).toContain("id: playwright-cache");
    expect(workflow).toContain(
      "- if: steps.playwright-cache.outputs.cache-hit != 'true'\n        run: pnpm exec playwright install --with-deps chromium",
    );
    // System dependencies are not in the cache, so a hit still installs them.
    expect(workflow).toContain(
      "- if: steps.playwright-cache.outputs.cache-hit == 'true'\n        run: pnpm exec playwright install-deps chromium",
    );
  });
});
