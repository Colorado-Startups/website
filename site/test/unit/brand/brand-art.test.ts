import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { BRAND_NAMES, brandArt, brandArtUrl } from "../../../src/components/art/art-assets";
import { PLACE_ART_ALT, REGION_BRAND_STEM } from "../../../src/components/art/keepers";
import { AMBIENT_CLIPS } from "../../../src/components/media/rive-scenes";
import { PLACE_CREDITS, WEBSITE_ART_CREDITS } from "../../../src/lib/brand-credits";
import { COLYMPUS_REGION_LORE } from "../../../src/lib/colympus/colympus";

// Brand v3 art comes only from a pinned brand release (brand.lock.json, pulled
// by scripts/brand/pull.mjs). Every name the site uses is locked and pulled at
// every size it lists; each place painting also has an alt and a photo credit
// (keeper portraits: art-components.test.ts), and nothing else resolves.
const repo = path.resolve(__dirname, "../../../..");
const lock = JSON.parse(readFileSync(path.join(repo, "brand.lock.json"), "utf8")) as { files: Record<string, string> };
const PLACES = Object.keys(PLACE_ART_ALT) as (keyof typeof PLACE_ART_ALT)[];

describe("brand art", () => {
  it.each(BRAND_NAMES)("%s is locked and pulled at every size it lists", (name) => {
    expect(Object.keys(lock.files).some((p) => p.replace(/^.*\//, "").replace(/\.[a-z]+$/, "") === name), name).toBe(true);
    const art = brandArt(`brand/${name}`)!;
    for (const entry of art.srcset.split(", ")) {
      const url = entry.split(" ")[0]!;
      expect(url, entry).toMatch(/\?v=[0-9a-f]{8}$/);
      expect(existsSync(path.join(repo, "site/public", url.split("?")[0]!)), entry).toBe(true);
    }
  });

  it.each(PLACES)("place %s is pulled at 720 and 1440, captioned and credited", (name) => {
    const hash = lock.files[`dist/places/${name}.jpg`]!.slice(0, 8);
    expect(Object.keys(lock.files)).toContain(`dist/places/${name}.jpg`);
    expect(brandArt(`brand/${name}`)?.srcset).toBe(`/art/brand/${name}-720.webp?v=${hash} 720w, /art/brand/${name}-1440.webp?v=${hash} 1440w`);
    expect(PLACE_ART_ALT[name].length).toBeGreaterThan(20);
    expect(PLACE_CREDITS[name].credit).toMatch(/photo/i);
  });

  it("credits every pulled picture on /credits/, and says Hero Agent beside each keeper", () => {
    const credited = new Set([...Object.keys(PLACE_CREDITS), ...WEBSITE_ART_CREDITS.flatMap((w) => w.names)]);
    expect(BRAND_NAMES.filter((n) => !credited.has(n))).toEqual([]);
    for (const w of WEBSITE_ART_CREDITS.filter((c) => /^(communitas|resourcus|publicus)$/.test(c.names[0]!))) {
      expect(w.picture, w.names[0]).toContain("Hero Agent");
    }
  });

  it("resolves no other key", () => {
    expect(brandArt("brand/nowhere")).toBeUndefined();
    expect(brandArt("hero/hall")).toBeUndefined();
    expect(() => brandArtUrl("brand/nowhere")).toThrow(/Unknown brand art key/);
    expect(() => brandArtUrl("brand/boulder", 999)).toThrow(/does not have width/);
  });

  it("emits matching ?v=<sha8> hashes via brandArtUrl and bans literal /art/brand/*.webp in site/src (#473)", () => {
    expect(brandArtUrl("brand/boulder", 1440)).toBe(brandArt("brand/boulder")!.src);
    expect(brandArtUrl("brand/boulder")).toBe(brandArt("brand/boulder")!.src);
    expect(AMBIENT_CLIPS.photonics.poster).toBe(brandArtUrl("brand/boulder", 1440));
    expect(AMBIENT_CLIPS.fusion.poster).toBe(brandArtUrl("brand/fortcollins", 1440));
    for (const region of COLYMPUS_REGION_LORE) {
      expect(region.crest).toBe(brandArtUrl(`brand/${REGION_BRAND_STEM[region.id]}-512`, 512));
    }

    const srcDir = path.join(repo, "site/src");
    const artAssetsPath = path.join(srcDir, "components/art/art-assets.ts");
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (full !== artAssetsPath && /\.(astro|ts|tsx|js|mjs|css)$/.test(entry.name)) {
          const text = readFileSync(full, "utf8");
          if (/\/art\/brand\/[^"'\s)]*\.webp/.test(text)) {
            hits.push(path.relative(repo, full));
          }
        }
      }
    };
    walk(srcDir);
    expect(hits).toEqual([]);
  });
});
