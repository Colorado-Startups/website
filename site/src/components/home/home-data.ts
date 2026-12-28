// The home page's figures and counts, read at build time.
//
// THEMES: the three Why Colorado panels. Each tile is one fact from
// data/positions/facts.yaml, shown with that fact's value and source line
// (`short`); factById() stops the build if an id goes missing, so the page can
// never show an unsourced figure. The tile labels are shortened from each
// fact's own label and keep its meaning.
//
// homeCounts(): the four Explore tiles, counted from the same data the pages
// and /data/*.json use, so the numbers never drift from the pages they open.
import { getCollection } from "astro:content";

import { type PlaceRegion, type RegionId } from "@cs/shared";

import perks from "../../../../data/perks/open-perks.json";
import { TEAMMATES } from "../../lib/colympus/colympus";
import { GUIDE_SLUGS } from "../../lib/guides/guides";
import { buildBoard, latestEdition } from "../../lib/leaderboard/board";
import { CONTRIBUTOR_SUMMARY } from "../../lib/leaderboard/contributors";
import { summarizePerkViews } from "../../lib/perks/perk-views";
import { dedupeRegionInvestors } from "../../lib/regions/activity";
import { ELSEWHERE, REGIONS } from "../../lib/regions/match";
import { factById, loadFacts } from "../../lib/seats/load";
import { activeGeoCards } from "../canvas/canvas-data";
import { SNAPSHOT, upcomingEvents } from "../events/events";

export interface StatTileData {
  value: string;
  label: string;
  source: string;
}

export interface Theme {
  title: string;
  region: RegionId;
  regionName: string;
  tiles: StatTileData[];
  /** How many 2026 Leaderboard honorees work in this theme. */
  honorees: string;
}

const SPEC = [
  {
    title: "Photonics & quantum",
    region: "photon-mountain",
    regionName: "Photon Mountain",
    tiles: [
      ["elevate-quantum-eda-award", "federal Tech Hub award to Elevate Quantum"],
      ["cu-physics-nobel-laureates", "Nobel laureates in CU Boulder physics"],
      ["cpia-photonics-companies", "photonics companies in Colorado"],
    ],
    honorees: "honorees-quantum-photonics",
  },
  {
    title: "Fusion & energy",
    region: "plasma-prairie",
    regionName: "Plasma Prairie",
    tiles: [
      ["csu-atlas-facility", "for ATLAS, CSU's laser facility with Marvel Fusion"],
      ["xcimer-raised", "raised by Xcimer Energy for laser fusion"],
      ["co-wind-share-2024", "of Colorado's electricity came from wind in 2024"],
    ],
    honorees: "honorees-energy-climate",
  },
  {
    title: "Space",
    region: "fluxon-ridge",
    regionName: "Fluxon Ridge",
    tiles: [
      ["guardians-in-colorado", "of all uniformed Space Force Guardians are in Colorado"],
      ["co-aerospace-jobs-edc", "private jobs in Colorado's aerospace cluster, an economic development group's estimate"],
      ["nasa-co-procurement-fy2023", "in NASA purchasing from Colorado"],
    ],
    honorees: "honorees-space-aerospace",
  },
] as const;

export function themes(): Theme[] {
  const facts = loadFacts();
  return SPEC.map((t) => ({
    title: t.title,
    region: t.region,
    regionName: t.regionName,
    tiles: t.tiles.map(([id, label]) => {
      const fact = factById(facts, id);
      return { value: String(fact.value), label, source: fact.short };
    }),
    honorees: String(factById(facts, t.honorees).value),
  }));
}

export interface HomeCounts {
  resources: number;
  companies: number;
  investors: number;
  sponsors: number;
  mentors: number;
  contributors: number;
  perks: number;
  perksTools: number;
  perksToolsCap: string;
  creditPrograms: number;
  creditProgramsCap: string;
  events: number;
  regions: number;
  colympus: number;
  guides: number;
}

export async function homeCounts(now = new Date()): Promise<HomeCounts> {
  const companies = (await getCollection("companies")).map((e) => e.data);
  const investors = (await getCollection("investors")).map((e) => e.data);
  const sponsors = await getCollection("sponsorLeaderboard");
  const mentors = await getCollection("mentorLeaderboard");
  const cards = await activeGeoCards();
  const edition = latestEdition((await getCollection("editions")).map((e) => e.data));
  const placeIds: PlaceRegion[] = [...REGIONS.map((r) => r.id), ELSEWHERE];
  const extraInvestors = placeIds.reduce(
    (sum, id) => sum + dedupeRegionInvestors(id, investors, cards, REGIONS).extraCards.length,
    0,
  );
  const perkSummary = summarizePerkViews(perks);
  return {
    resources: cards.length,
    companies: edition ? buildBoard(edition, companies).length : 0,
    investors: investors.length + extraInvestors,
    sponsors: sponsors.length,
    mentors: mentors.length,
    contributors: CONTRIBUTOR_SUMMARY.contributorsCount,
    perks: perks.length,
    perksTools: perkSummary.perksCount,
    perksToolsCap: perkSummary.perksCapLabel,
    creditPrograms: perkSummary.programsCount,
    creditProgramsCap: perkSummary.programsCapLabel,
    events: upcomingEvents(SNAPSHOT, now).length,
    regions: REGIONS.length,
    colympus: TEAMMATES.length,
    // The topic and city guides, plus the startup credits guide.
    guides: GUIDE_SLUGS.length + 1,
  };
}
