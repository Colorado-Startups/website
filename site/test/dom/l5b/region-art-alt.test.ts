import { REGION_IDS } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { PLACE_ART_ALT, REGION_ART_ALT, REGION_BRAND_STEM, type RegionArtId } from "../../../src/components/art/keepers";
import { contentPages } from "../pages";

// Brand v3 place paintings (brand/<place>) carry PLACE_ART_ALT captions, and
// brand v5.9.0 region paintings (brand/<regionId>) carry REGION_ART_ALT captions.
// Built HTML from dist/.

type Place = keyof typeof PLACE_ART_ALT;

const isPlace = (name: string): name is Place => Object.hasOwn(PLACE_ART_ALT, name);
const STEM_TO_REGION = new Map<string, RegionArtId>(
  (Object.entries(REGION_BRAND_STEM) as [RegionArtId, string][]).map(([id, stem]) => [stem, id]),
);
const isRegionStem = (name: string) => STEM_TO_REGION.has(name);

const allBrandFigures = contentPages()
  .filter((p) => p.html.includes("brand/"))
  .flatMap((p) =>
    [...new DOMParser().parseFromString(p.html, "text/html").querySelectorAll<HTMLElement>('[data-art^="brand/"]')].map(
      (fig) => [p.route, fig.dataset.art!.slice("brand/".length), fig.querySelector("img")?.getAttribute("alt")] as const,
    ),
  );

// Only the place paintings: the brand's hall scenes (brand/passage,
// brand/founders) carry their own alts, checked in page-polish/founders-404.test.ts.
const shownPlaces = allBrandFigures.filter(
  (row): row is readonly [string, Place, string | null | undefined] => isPlace(row[1]),
);
const shownRegions = allBrandFigures
  .filter((row) => isRegionStem(row[1]))
  .map((row) => [row[0], STEM_TO_REGION.get(row[1])!, row[2]] as const);

describe("the brand place paintings", () => {
  it("appear on the seat pages and city guides", () => {
    const routes = new Set(shownPlaces.map(([route]) => route));
    for (const r of ["/get-involved/fluxon-ridge-connector/", "/guides/startups-in-boulder/"]) {
      expect(routes.has(r), r).toBe(true);
    }
    for (const place of ["boulder", "springs", "fortcollins", "golden"] as const) {
      expect(shownPlaces.some(([, p]) => p === place), place).toBe(true);
    }
  });

  it.each(shownPlaces)("%s (%s): the alt is the brand's caption", (_route, place, alt) => {
    expect(alt).toBe(PLACE_ART_ALT[place]);
  });
});

describe("the brand region paintings", () => {
  it("appear on all 7 region pages and /get-involved/", () => {
    const routes = new Set(shownRegions.map(([route]) => route));
    expect(routes.has("/get-involved/"), "/get-involved/").toBe(true);
    for (const id of REGION_IDS) {
      expect(routes.has(`/regions/${id}/`), `/regions/${id}/`).toBe(true);
      expect(shownRegions.some(([, r]) => r === id), id).toBe(true);
    }
  });

  it.each(shownRegions)("%s (%s): the alt is the brand's region caption", (_route, regionId, alt) => {
    expect(alt).toBe(REGION_ART_ALT[regionId]);
  });
});
