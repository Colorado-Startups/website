import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import YAML from "yaml";

import { SOURCE, TARGET, renderTokens } from "../../scripts/sync-brand.mjs";

// tokens.css is generated from 01_doctrine/brand_tokens.yaml. A hand edit to the
// CSS, or a YAML change without a rebuild, fails here.
describe("brand tokens", () => {
  it("tokens.css equals the render of brand_tokens.yaml", () => {
    expect(readFileSync(TARGET, "utf8")).toBe(renderTokens(readFileSync(SOURCE, "utf8")));
  });

  it("declares the colors the components rely on", () => {
    const css = readFileSync(TARGET, "utf8");
    for (const name of ["ground", "surface", "text", "accent", "on-accent", "link", "community", "fire", "night", "border", "focus"]) {
      expect(css).toContain(`--c-${name}:`);
    }
  });

  // The color block copies brand v3's light set (Colorado-Startups/brand
  // dist/tokens.json, pulled at the brand.lock.json tag by scripts/brand/pull.mjs):
  // no role missing, none extra, no hex drift. The region roles are checked
  // like any other.
  it("matches the brand's tokens.json, role for role", () => {
    const brand = JSON.parse(readFileSync(path.join(__dirname, "../../public/art/brand/tokens.json"), "utf8")) as {
      color: Record<string, { $value?: { hex: string } }>;
    };
    const site = (YAML.parse(readFileSync(SOURCE, "utf8")) as { color: Record<string, string> }).color;
    const roles = Object.keys(brand.color).filter((k) => !k.startsWith("$"));
    expect(Object.keys(site).sort()).toEqual(roles.sort());
    for (const role of roles) expect(site[role].toUpperCase(), role).toBe(brand.color[role].$value!.hex.toUpperCase());
  });

  // Light only (brand decision 69): no night color overrides, and no dark media
  // or data-theme="dark" blocks in tokens.css.
  it("stays light only, with no dark overrides in YAML or tokens.css", () => {
    const brand = JSON.parse(readFileSync(path.join(__dirname, "../../public/art/brand/tokens.json"), "utf8")) as {
      color: Record<string, { $extensions?: { "org.coloradostartups.brand"?: { night?: { hex: string } } } }>;
    };
    const tokens = YAML.parse(readFileSync(SOURCE, "utf8")) as {
      color: Record<string, string>;
      night?: Record<string, string>;
      contrast_night?: unknown;
    };
    expect(tokens.night).toBeUndefined();
    expect(tokens.contrast_night).toBeUndefined();
    for (const [k, v] of Object.entries(brand.color)) {
      if (k.startsWith("$")) continue;
      expect(v.$extensions?.["org.coloradostartups.brand"]?.night, k).toBeUndefined();
    }
    const css = readFileSync(TARGET, "utf8");
    expect(css).toContain("color-scheme: only light;");
    expect(css).not.toContain("@media (prefers-color-scheme: dark)");
    expect(css).not.toContain('[data-theme="dark"]');
    expect(css.toUpperCase()).not.toContain("#000A33");
  });

  it("refuses an alias pointing at an unknown color", () => {
    expect(() => renderTokens('color: { ground: "#FFFFFF" }\nalias: { nope: "missing" }\n')).toThrow(/missing/);
  });
});
