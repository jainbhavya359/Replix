import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { expect, it } from "vitest";

function documents(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (
      [
        ".git",
        ".tools",
        "dist",
        "node_modules",
        "test-results",
        "playwright-report",
      ].includes(entry.name)
    )
      return [];
    const path = join(dir, entry.name);
    return entry.isDirectory()
      ? documents(path)
      : path.endsWith(".md")
        ? [path]
        : [];
  });
}
it("resolves local Markdown file links and lists 16 lessons", () => {
  const files = documents(".");
  expect(
    files.filter((file) => file.startsWith(join("learn", "01-local-database"))),
  ).toHaveLength(16);
  for (const file of files) {
    const md = readFileSync(file, "utf8");
    for (const [, target] of md.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
      if (target && !target.startsWith("https://"))
        expect(
          existsSync(resolve(dirname(file), target)),
          file + " -> " + target,
        ).toBe(true);
    }
  }
});
