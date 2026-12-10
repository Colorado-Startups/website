// The Activity Leaderboard's pure math (Paul, 2026-12-09: "Regions are always
// ranked. We're making everything a game with fun and friendly competition.").
// No Astro imports: the pages load collections and pass data in, and
// test/unit/l8/activity.test.ts runs this in plain Node.
//
// Four counts per region, each read from the canonical collection the matching
// general page shows, so a count never double-counts:
//   startups   Leaderboard honorees by headquarters city
//   investors  data/investors/firms plus investor-type resource cards, deduped
//   events     upcoming calendar events by venue city
//   resources  active non-investor Startup Resources cards by city
import { REGION_META, type Company, type Investor, type Region, type RegionId, type ResourceCard } from "@cs/shared";

import type { CalendarEvent } from "../../components/events/events";
import { placeRegion } from "../data/open-data";
import { regionForCity } from "./match";

export interface RegionCounts {
  startups: number;
  investors: number;
  events: number;
  resources: number;
}

export interface RegionActivity extends RegionCounts {
  id: RegionId;
  rank: number;
  score: number;
  /** score as a share of the leader's, 0 to 1 (1 for the leader; 0 when every score is 0). */
  shareOfLeader: number;
  siteUrl: string;
  repoUrl: string;
  boardUrl: string;
  mcpUrl: string;
}

export const ACTIVITY_FORMULA = "Score = Startups + Investors + Upcoming Events + Non-Investor Resources";

/** A name as a dedup key: case, spacing and punctuation collapsed. */
export function nameKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Counts for one region from the canonical collections. */
export function regionCounts(
  region: RegionId,
  board: readonly Company[],
  investors: readonly Investor[],
  cards: readonly ResourceCard[],
  events: readonly CalendarEvent[],
  regions?: readonly Region[],
): RegionCounts {
  const startups = board.filter((c) => regionForCity(c.hq_city, regions) === region).length;
  // Investors: the firms collection and the directory's investor cards, deduped
  // by id and by normalized name so a firm listed in both counts once.
  const seenFirmIds = new Set<string>();
  const countedNames = new Set<string>();
  let investorCount = 0;
  for (const inv of investors) {
    if (regionForCity(inv.hq_city, regions) !== region) continue;
    if (seenFirmIds.has(inv.id)) continue;
    seenFirmIds.add(inv.id);
    countedNames.add(nameKey(inv.name));
    investorCount++;
  }
  for (const c of cards) {
    if (c.type !== "investor") continue;
    if (regionForCity(c.city, regions) !== region) continue;
    const key = nameKey(c.name);
    if (countedNames.has(key)) continue;
    countedNames.add(key);
    investorCount++;
  }
  const eventCount = events.filter((e) => placeRegion(e.location, regions) === region).length;
  const resourceCount = cards.filter((c) => c.type !== "investor" && regionForCity(c.city, regions) === region).length;
  return { startups, investors: investorCount, events: eventCount, resources: resourceCount };
}

/** The six regions ranked #1 to #6 by activity, deterministic at every tie. */
export function rankRegions(
  regions: readonly Region[],
  countsFor: (id: RegionId) => RegionCounts,
): RegionActivity[] {
  const rows = regions.map((r) => {
    const counts = countsFor(r.id);
    const score = counts.startups + counts.investors + counts.events + counts.resources;
    const meta = REGION_META[r.id];
    return {
      id: r.id,
      ...counts,
      score,
      order: r.order,
      rank: 0,
      shareOfLeader: 0,
      siteUrl: meta.siteUrl,
      repoUrl: `https://github.com/${meta.repo}`,
      boardUrl: `https://github.com/orgs/Colorado-Startups/projects/${meta.boardNumber}`,
      mcpUrl: `https://${meta.domain}/mcp`,
    };
  });
  rows.sort(
    (a, b) =>
      b.score - a.score ||
      b.startups - a.startups ||
      b.investors - a.investors ||
      b.events - a.events ||
      b.resources - a.resources ||
      a.order - b.order,
  );
  const leader = rows[0]?.score ?? 0;
  return rows.map(({ order: _order, ...row }, i) => ({
    ...row,
    rank: i + 1,
    shareOfLeader: leader === 0 ? 0 : row.score / leader,
  }));
}
