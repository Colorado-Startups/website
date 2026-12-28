// The four figures at the top of each region page, read at build time. Each
// tile is one fact from data/positions/facts.yaml, shown with that fact's
// value and source line (`short`), as the home page's Why Colorado panels do
// (home/home-data.ts). factById() stops the build if an id goes missing, so a
// region page can never show an unsourced figure. Each label is shortened from
// the fact's own label and keeps its meaning. Every fact is about the region:
// its people, its research and its anchors. The home page's statewide theme
// figures are not repeated here.
import type { RegionId } from "@cs/shared";

import { factById, loadFacts } from "../../lib/seats/load";
import type { StatTileData } from "../home/home-data";

// Only the three regions whose tiles read data/positions/facts.yaml; the three
// 2026-12-09 regions carry inline tiles below while facts.yaml stays frozen.
export const REGION_TILES: Partial<Record<RegionId, readonly (readonly [factId: string, label: string])[]>> = {
  "photon-mountain": [
    ["pop-denver-metro", "people in the Denver-Aurora-Centennial metro area"],
    ["denver-boulder-ecosystem-value", "Denver-Boulder startup ecosystem value, mid-2023 to 2025"],
    ["cu-boulder-startups", "startups spun out of CU Boulder technology"],
    ["quantum-commons-acres", "acres for the Quantum Commons, a campus for quantum companies in Arvada"],
  ],
  "plasma-prairie": [
    ["noco-population", "people in Larimer and Weld counties"],
    ["csu-ife-hub", "national inertial fusion energy hubs the Energy Department funded in 2023 is led by CSU"],
    ["csu-research", "in sponsored research spending at CSU"],
    ["csu-enrollment", "students at CSU in Fort Collins, a record"],
  ],
  "fluxon-ridge": [
    ["fluxon-ridge-metro-pop", "people in the Colorado Springs metro area"],
    ["peterson-personnel-fy2025", "military and civilian personnel at Peterson Space Force Base"],
    ["schriever-staff", "military and civilian staff at Schriever Space Force Base"],
    ["usafa-cadets", "cadets at the US Air Force Academy"],
  ],
};

// The three 2026-12-09 regions read inline tiles instead of data/positions/facts.yaml,
// which the Wave 1B brief froze. Each value was verified against its source on
// 2026-12-09 and 2026-12-10: the Fitzsimons master plan, CU's September 2024
// research release, the 2020 Census, Centennial Airport, US Space Force (2024),
// the FAA, Guinness World Records, and Fort Lewis College.
const INLINE_TILES: Partial<Record<RegionId, readonly StatTileData[]>> = {
  "neuron-basin": [
    { value: "184 acres", label: "Fitzsimons Innovation Community campus in Aurora", source: "Fitzsimons Innovation Community master plan" },
    { value: "30,000", label: "researchers, faculty and staff the Fitzsimons campus supports", source: "Fitzsimons Innovation Community master plan" },
    { value: "$910M", label: "sponsored research funding and gifts at CU Anschutz, fiscal 2024, a record", source: "University of Colorado, September 2024" },
    { value: "386,261", label: "people in Aurora, Colorado's third largest city, 2020 census", source: "US Census Bureau, 2020" },
  ],
  "graviton-upland": [
    { value: "360,725", label: "aircraft operations at Centennial Airport in 2023, the busiest general aviation airport in the nation", source: "Centennial Airport fact sheet" },
    { value: "125+", label: "aviation businesses based at Centennial Airport", source: "Centennial Airport" },
    { value: "12,000+", label: "base personnel at Buckley Space Force Base", source: "US Space Force, 2024" },
    { value: "11th", label: "commercial launch site license the FAA issued in the United States, to nearby Colorado Air and Space Port in Watkins in 2018", source: "Federal Aviation Administration, August 2018" },
  ],
  "therma-mesa": [
    { value: "1,002 ft", label: "measured depth of Pagosa Springs' Mother Spring, the deepest geothermal hot spring measured by a plumb line", source: "Guinness World Records, 2011" },
    { value: "3,544", label: "students at Fort Lewis College in Durango, fall 2024", source: "Fort Lewis College fact sheet" },
    { value: "1882", label: "the year trains first ran on what is now the Durango and Silverton Narrow Gauge Railroad", source: "Durango and Silverton Narrow Gauge Railroad" },
    { value: "55,638", label: "people in La Plata County, 2020 census", source: "US Census Bureau, 2020" },
  ],
  "zeolite-plateau": [
    { value: "155,703", label: "people in Mesa County, 2020 census", source: "US Census Bureau, 2020" },
    { value: "9,785", label: "students at Colorado Mesa University in Grand Junction, fall 2024", source: "IPEDS, Fall 2024" },
    { value: "500 sq mi", label: "approximate area of Grand Mesa, the world's largest flat-topped mountain", source: "Wikipedia: Grand Mesa" },
    { value: "1911", label: "the year Colorado National Monument was established", source: "National Park Service" },
  ],
};

/** A region's tiles, each with its value and source line. */
export function regionTiles(region: RegionId): StatTileData[] {
  const inline = INLINE_TILES[region];
  if (inline) return [...inline];
  const facts = loadFacts();
  const entries = REGION_TILES[region];
  if (!entries) throw new Error(`no tiles for region "${region}" (components/regions/region-tiles.ts)`);
  return entries.map(([id, label]) => {
    const fact = factById(facts, id);
    return { value: String(fact.value), label, source: fact.short };
  });
}
