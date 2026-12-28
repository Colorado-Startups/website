import { existsSync } from "node:fs";
import path from "node:path";

import { REGION_IDS } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { REGION_BRAND_STEM, REGION_CLIP, type RegionArtId } from "../../../src/components/art/keepers";
import { DIST_DIR, readDist } from "../pages";

// Brand v5.9.0 (Decision 146) bridged via REGION_BRAND_STEM until Decision 150
// brand assets release: all 7 regions have a sunlit BT.709 hero video loop
// over their dist/regions/<stem>.jpg painting and a crest on their chip.
const doc = (rel: string) => new DOMParser().parseFromString(readDist(rel), "text/html");
const WANT_CLIP: Record<RegionArtId, string> = {
  "photon-mountain": "region-photon-mountain",
  "fluxon-ridge": "region-space-peak",
  "plasma-prairie": "region-fusion-canyon",
  "neuron-basin": "region-genome-basin",
  "graviton-upland": "region-aero-plateau",
  "therma-mesa": "region-therma-caldera",
  "zeolite-plateau": "region-helios-mesa",
};

describe("brand v5.9.0 region hero clips", () => {
  it("gives all 7 regions a clip, each paired with its own region painting", () => {
    expect(REGION_CLIP).toEqual(WANT_CLIP);
  });

  it("plays each region's clip on its page, muted, paused for assistive tech, from pulled files", () => {
    const clipIds = Object.keys(REGION_CLIP) as RegionArtId[];
    const clips = clipIds.map((id) => {
      const video = doc(`regions/${id}/index.html`).querySelector<HTMLVideoElement>(".region-art__media video[data-region-clip]");
      expect(video, id).not.toBeNull();
      expect(video!.hasAttribute("muted"), id).toBe(true);
      expect(video!.getAttribute("aria-hidden"), id).toBe("true");
      const sources = [...video!.querySelectorAll("source")].map((s) => s.getAttribute("src")!);
      const name = WANT_CLIP[id];
      expect(sources, id).toEqual([`/art/brand/${name}.webm`, `/art/brand/${name}.mp4`]);
      for (const src of sources) expect(existsSync(path.join(DIST_DIR, src)), src).toBe(true);
      return name;
    });
    expect(new Set(clips).size).toBe(REGION_IDS.length);
  });
});

describe("brand v4.3.0 crests", () => {
  it("shows 7 crests on /regions/, each 32 px or larger with alt text naming its region", () => {
    const page = doc("regions/index.html");
    const crests = REGION_IDS.map((id) => {
      const img = page.querySelector<HTMLImageElement>(`.region-chips [data-region='${id}'] img.region-chip__crest`);
      expect(img, id).not.toBeNull();
      expect(Number(img!.getAttribute("width")), id).toBeGreaterThanOrEqual(32);
      expect(Number(img!.getAttribute("height")), id).toBeGreaterThanOrEqual(32);
      expect(img!.getAttribute("alt"), id).toMatch(/crest/);
      const name = page.querySelector(`.region-chips [data-region='${id}'] .region-chip__name`)?.textContent?.trim();
      expect(img!.getAttribute("alt"), id).toContain(name);
      const stem = REGION_BRAND_STEM[id];
      const src = img!.getAttribute("src")!;
      expect(src, id).toMatch(new RegExp(`^/art/brand/${stem}-512-512\\.webp\\?v=[0-9a-f]{8}$`));
      expect(existsSync(path.join(DIST_DIR, src.split("?")[0]!)), src).toBe(true);
      return img!.getAttribute("alt");
    });
    expect(new Set(crests).size).toBe(REGION_IDS.length);
  });
});
