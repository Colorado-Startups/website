// Verifies every plugin SKILL.md frontmatter parses cleanly with strict YAML.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const PLUGINS_DIR = new URL("../../../plugins/", import.meta.url);

function findSkillFiles(dir: URL): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const child = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, dir);
    if (entry.isDirectory()) {
      results.push(...findSkillFiles(child));
    } else if (entry.name === "SKILL.md") {
      results.push(fileURLToPath(child));
    }
  }
  return results.sort();
}

describe("plugin SKILL.md frontmatter", () => {
  const files = findSkillFiles(PLUGINS_DIR);

  it("finds at least the 5 canonical plugin skills", () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  it.each(files)("%s parses cleanly with strict YAML", (filePath) => {
    const raw = readFileSync(filePath, "utf8");
    const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    expect(match, `${path.basename(filePath)} missing YAML frontmatter`).not.toBeNull();
    const doc = parse(match![1]!, { strict: true }) as Record<string, unknown>;
    expect(typeof doc.name).toBe("string");
    expect((doc.name as string).trim().length).toBeGreaterThan(0);
    expect(typeof doc.description).toBe("string");
    expect((doc.description as string).trim().length).toBeGreaterThan(0);
  });
});
