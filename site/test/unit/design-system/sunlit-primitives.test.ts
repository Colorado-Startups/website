import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Sunlit Olympus light-theme primitives (Board #13 Card 1).
// Ensures the header spectrum rule uses all 7 region tokens and that core
// styles, header, and footer stay strictly light-only.

const read = (rel: string) => readFileSync(new URL(`../../../${rel}`, import.meta.url), "utf8");

const REGION_TOKENS = [
  "--c-region-photon-mountain",
  "--c-region-plasma-prairie",
  "--c-region-graviton-upland",
  "--c-region-fluxon-ridge",
  "--c-region-zeolite-plateau",
  "--c-region-neuron-basin",
  "--c-region-therma-mesa",
] as const;

const LIGHT_ONLY_FILES = [
  "src/styles/hall.css",
  "src/styles/global.css",
  "src/components/ui/SiteHeader.astro",
  "src/components/ui/SiteFooter.astro",
] as const;

function styleBlock(source: string): string {
  const start = source.indexOf("<style>");
  const end = source.indexOf("</style>", start);
  return start >= 0 && end >= 0 ? source.slice(start, end) : "";
}

function ruleBody(css: string, selector: string): string | undefined {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].trim() === selector) return m[2];
  }
  return undefined;
}

describe("SiteHeader.astro spectrum rule", () => {
  const style = styleBlock(read("src/components/ui/SiteHeader.astro"));

  it("includes all 7 region tokens in .site-header::after", () => {
    const after = ruleBody(style, ".site-header::after");
    expect(after, "missing .site-header::after rule").toBeDefined();
    for (const token of REGION_TOKENS) {
      expect(after, `missing ${token}`).toContain(`var(${token})`);
    }
    expect(after).toMatch(/pointer-events:\s*none/);
  });
});

describe("Sunlit Olympus light-only constraint", () => {
  it.each(LIGHT_ONLY_FILES)("%s contains no dark-theme overrides", (file) => {
    const src = read(file);
    expect(src).not.toContain("prefers-color-scheme: dark");
    expect(src).not.toContain('[data-theme="dark"]');
    expect(src.toUpperCase()).not.toContain("#000A33");
  });
});
