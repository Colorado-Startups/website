// #147: the nomination form fills in the county from the city. Every city the
// site already names must have its counties, and every county must be one the
// form's select offers.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { COLORADO_COUNTIES } from "../../../src/lib/leaderboard/counties";
import { countiesForCity, listedCity, PLACE_COUNTIES } from "../../../src/lib/leaderboard/place-counties";
import { COLORADO_PLACES } from "../../../src/lib/leaderboard/places";

const REGIONS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../data/regions");

// Wave 1 keeps site/src/lib/leaderboard/place-counties.ts untouched to stay
// disjoint from open PR #204; Wave 2 adds these 22 new 6-Place cities to PLACE_COUNTIES.
const W2_PENDING_CITIES = new Set([
  "Bayfield",
  "Bennett",
  "Cherry Hills Village",
  "Commerce City",
  "Cortez",
  "Dolores",
  "Dove Valley",
  "Foxfield",
  "Glendale",
  "Ignacio",
  "Inverness",
  "Mancos",
  "Meridian",
  "Mountain Village",
  "Northglenn",
  "Ouray",
  "Rico",
  "Ridgway",
  "Sheridan",
  "Silverton",
  "Telluride",
  "Watkins",
]);

function regionCities(): string[] {
  return readdirSync(REGIONS)
    .filter((f) => f.endsWith(".yaml"))
    .flatMap((f) => {
      const r = parse(readFileSync(path.join(REGIONS, f), "utf8")) as { cities?: string[]; nearby?: string[] };
      return [...(r.cities ?? []), ...(r.nearby ?? [])];
    })
    .filter((city) => !W2_PENDING_CITIES.has(city));
}

describe("PLACE_COUNTIES", () => {
  it("covers every Colorado HQ city on the Leaderboard map", () => {
    const missing = Object.keys(COLORADO_PLACES).filter((city) => countiesForCity(city).length === 0);
    expect(missing).toEqual([]);
  });

  it("covers every core and nearby city in data/regions/", () => {
    const cities = regionCities();
    expect(cities.length).toBeGreaterThan(10);
    expect(cities.filter((city) => countiesForCity(city).length === 0)).toEqual([]);
  });

  it("names only counties the form's select offers, each once per city", () => {
    const known = new Set<string>(COLORADO_COUNTIES);
    for (const [city, counties] of Object.entries(PLACE_COUNTIES)) {
      expect(counties.length, city).toBeGreaterThan(0);
      expect(new Set(counties).size, city).toBe(counties.length);
      expect(counties.filter((c) => !known.has(c)), city).toEqual([]);
    }
  });
});

describe("countiesForCity", () => {
  it("matches a city however it is typed", () => {
    expect(countiesForCity("  fort   collins ")).toEqual(["Larimer"]);
    expect(countiesForCity("COLORADO SPRINGS")).toEqual(["El Paso"]);
  });

  it("lists every county of a city in more than one", () => {
    expect(countiesForCity("Aurora")).toEqual(["Adams", "Arapahoe", "Douglas"]);
    expect(countiesForCity("Longmont")).toEqual(["Boulder", "Weld"]);
  });

  it("gives the listed spelling of a city typed another way", () => {
    expect(listedCity(" aurora ")).toBe("Aurora");
    expect(listedCity("Seattle")).toBeUndefined();
  });

  it("knows nothing of a city it does not list", () => {
    expect(countiesForCity("Seattle")).toEqual([]);
    expect(countiesForCity("")).toEqual([]);
  });
});
