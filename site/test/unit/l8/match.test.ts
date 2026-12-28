// L8: regionForCity() and the region data it reads. Core cities, nearby
// cities and unknown cities, as the lane file asks, plus the data rules that
// keep the lookup unambiguous.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { REGION_IDS, type Region } from "@cs/shared";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { cityKey, ELSEWHERE, parseRegions, REGIONS, regionForCity } from "../../../src/lib/regions/match";

const DATA = fileURLToPath(new URL("../../../../data/regions/", import.meta.url));
const yamlOf = (id: string) => parse(readFileSync(path.join(DATA, `${id}.yaml`), "utf8")) as Record<string, unknown>;

describe("REGIONS", () => {
  it("loads the seven regions from data/regions/ in display order", () => {
    expect(REGIONS.map((r) => r.id)).toEqual(["photon-mountain", "fluxon-ridge", "plasma-prairie", "neuron-basin", "graviton-upland", "therma-mesa", "zeolite-plateau"]);
    expect(REGIONS.map((r) => r.order)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  // Decision 45, re-cut by Paul on 2026-11-15: the cities on the corners of
  // each region's road loop (data/geo/boundaries.yaml), about Silicon Valley's size.
  it("keeps the cities Paul named", () => {
    const cities = Object.fromEntries(REGIONS.map((r) => [r.id, r.cities]));
    expect(cities).toEqual({
      "photon-mountain": ["Boulder", "Golden", "Arvada", "Denver"],
      "fluxon-ridge": ["Colorado Springs", "Fountain"],
      "plasma-prairie": ["Fort Collins", "Loveland", "Windsor", "Greeley"],
      "neuron-basin": ["Aurora", "Glendale", "Cherry Hills Village"],
      "graviton-upland": ["Centennial", "Lone Tree", "Greenwood Village"],
      "therma-mesa": ["Durango", "Bayfield", "Ignacio"],
      "zeolite-plateau": ["Grand Junction", "Fruita", "Palisade"],
    });
  });
});

describe("regionForCity", () => {
  it.each([
    ["Boulder", "photon-mountain"],
    ["Golden", "photon-mountain"],
    ["Arvada", "photon-mountain"],
    ["Denver", "photon-mountain"],
    ["Colorado Springs", "fluxon-ridge"],
    ["Fountain", "fluxon-ridge"],
    ["Fort Collins", "plasma-prairie"],
    ["Loveland", "plasma-prairie"],
    ["Windsor", "plasma-prairie"],
    ["Greeley", "plasma-prairie"],
    ["Aurora", "neuron-basin"],
    ["Glendale", "neuron-basin"],
    ["Cherry Hills Village", "neuron-basin"],
    ["Centennial", "graviton-upland"],
    ["Lone Tree", "graviton-upland"],
    ["Greenwood Village", "graviton-upland"],
    ["Durango", "therma-mesa"],
    ["Bayfield", "therma-mesa"],
    ["Ignacio", "therma-mesa"],
  ])("maps the core city %s to %s", (city, region) => {
    expect(regionForCity(city)).toBe(region);
  });

  it.each([
    ["Louisville", "photon-mountain"],
    ["Longmont", "photon-mountain"],
    ["Castle Rock", "graviton-upland"],
    ["Parker", "graviton-upland"],
    ["Pagosa Springs", "therma-mesa"],
    ["Monument", "fluxon-ridge"],
    ["Manitou Springs", "fluxon-ridge"],
    ["Cascade", "fluxon-ridge"],
    ["Security-Widefield", "fluxon-ridge"],
    ["Pueblo", "fluxon-ridge"],
    ["Wellington", "plasma-prairie"],
    ["Timnath", "plasma-prairie"],
    ["Estes Park", "plasma-prairie"],
  ])("maps the nearby city %s to %s", (city, region) => {
    expect(regionForCity(city)).toBe(region);
  });

  it("ignores case, extra spaces and a trailing Colorado", () => {
    expect(regionForCity("  boulder ")).toBe("photon-mountain");
    expect(regionForCity("Fort   Collins")).toBe("plasma-prairie");
    expect(regionForCity("Denver, CO")).toBe("photon-mountain");
    expect(regionForCity("Colorado Springs, Colorado")).toBe("fluxon-ridge");
  });

  // The default fallback (fallbackRegion in src/lib/regions/match.ts; Paul's
  // rule is a Project 2 card). When Paul writes his own rule, these cases
  // change with it.
  it.each(["Steamboat Springs", "Frederick", "Bailey", "Nowhere Junction"])(
    "sends the unlisted city %s to elsewhere",
    (city) => {
      expect(regionForCity(city)).toBe(ELSEWHERE);
    },
  );

  it("keeps out-of-state headquarters elsewhere, even when they name a Colorado city", () => {
    expect(regionForCity("Seattle, WA")).toBe(ELSEWHERE);
    expect(regionForCity("Bentonville, AR, with a Denver engineering team")).toBe(ELSEWHERE);
  });

  it("treats statewide, online and empty values as no city", () => {
    expect(regionForCity("statewide")).toBe(ELSEWHERE);
    expect(regionForCity("online")).toBe(ELSEWHERE);
    expect(regionForCity("   ")).toBe(ELSEWHERE);
  });

  it("reads the lists it is given", () => {
    const one: Region[] = [{ ...REGIONS[0]!, cities: ["Pueblo"], nearby: [] }];
    expect(regionForCity("Pueblo", one)).toBe("photon-mountain");
    expect(regionForCity("Denver", one)).toBe(ELSEWHERE);
  });
});

describe("parseRegions", () => {
  const docs = REGION_IDS.map(yamlOf);

  it("accepts the real files", () => {
    expect(parseRegions(docs).map((r) => r.id)).toEqual(["photon-mountain", "fluxon-ridge", "plasma-prairie", "neuron-basin", "graviton-upland", "therma-mesa", "zeolite-plateau"]);
  });

  it("refuses a city listed by two regions", () => {
    const clash = docs.map((d) => (d.id === "fluxon-ridge" ? { ...d, nearby: ["Boulder"] } : d));
    expect(() => parseRegions(clash)).toThrow(/"Boulder" is listed by both photon-mountain and fluxon-ridge/);
  });

  it("refuses the same city spelled two ways", () => {
    const clash = docs.map((d) => (d.id === "plasma-prairie" ? { ...d, nearby: ["denver, co"] } : d));
    expect(() => parseRegions(clash)).toThrow(/listed by both/);
  });

  it("refuses a missing or repeated region", () => {
    expect(() => parseRegions(docs.slice(0, 2))).toThrow(/exactly one file per region/);
    expect(() => parseRegions([...docs, docs[0]])).toThrow(/exactly one file per region/);
  });

  it("validates each file with RegionSchema", () => {
    const bad = docs.map((d) => (d.id === "fluxon-ridge" ? { ...d, cities: [] } : d));
    expect(() => parseRegions(bad)).toThrow();
  });
});

describe("cityKey", () => {
  it("normalizes spacing, case and a trailing state", () => {
    expect(cityKey(" Fort  Collins ")).toBe("fort collins");
    expect(cityKey("Denver, Colorado")).toBe("denver");
    expect(cityKey("Seattle, WA")).toBe("seattle, wa");
  });
});

describe("Plasma Prairie copy", () => {
  const pp = yamlOf("plasma-prairie");

  it("describes the Front Range shortgrass prairie with zero stale Fusion Canyon disclaimer", () => {
    expect(String(pp.summary)).toMatch(/shortgrass prairie/i);
    expect(String(pp.summary)).not.toMatch(/fusion canyon/i);
    expect(pp.note).toBeUndefined();
  });
});
