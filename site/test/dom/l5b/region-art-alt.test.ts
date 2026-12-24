import { REGION_IDS } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { PLACE_ART_ALT, REGION_ART_ALT, type RegionArtId } from "../../../src/components/art/keepers";
import { contentPages } from "../pages";

// Brand v3 place paintings (brand/<place>) carry PLACE_ART_ALT captions, and
// brand v5.9.0 region paintings (brand/<regionId>) carry REGION_ART_ALT captions.
// Built HTML from dist/.

type Place = keyof typeof PLACE_ART_ALT;

const isPlace = (name: string): name is Place => Object.hasOwn(PLACE_ART_ALT, name);
const isRegion = (name: string): name is RegionArtId => Object.hasOwn(REGION_ART_ALT, name);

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
const shownRegions = allBrandFigures.filter(
  (row): row is readonly [string, RegionArtId, string | null | undefined] => isRegion(row[1]),
);

describe("the brand place paintings", () => {
  it("appear on the seat pages and city guides", () => {
    const routes = new Set(shownPlaces.map(([route]) => route));
    for (const r of ["/get-involved/space-peak-connector/", "/guides/startups-in-boulder/"]) {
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
