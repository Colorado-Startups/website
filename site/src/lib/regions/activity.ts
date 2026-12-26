// The Activity Leaderboard's pure math (Paul, 2026-12-09: "Regions are always
// ranked. We're making everything a game with fun and friendly competition.").
// No Astro imports: the pages load collections and pass data in, and
// test/unit/l8/activity.test.ts runs this in plain Node.
//
// Eight counts per region, each read from the canonical collection the matching
// general page shows, so a count never double-counts:
//   startups        Leaderboard honorees by headquarters city
//   investors       data/investors/firms plus investor-type resource cards, deduped
//   angelInvestors  data/angel-investors/angels by headquarters city
//   sponsors        data/sponsor-leaderboard/sponsors by city
//   mentors         data/mentor-leaderboard/mentors by city
//   contributors    opted-in public-repo contributors (data/contributor-leaderboard/regions.yaml),
//                   scored by |additions| + |deletions| (deletions count equally with additions)
//   events          upcoming calendar events by venue city
//   resources       active non-investor Startup Resources cards by city
import {
  REGION_META,
  type AngelInvestorEntry,
  type Company,
  type ContributorEntry,
  type ContributorRegionOptIn,
  type Investor,
  type MentorEntry,
  type OpenResourceCard,
  type PlaceRegion,
  type Region,
  type RegionId,
  type SponsorEntry,
} from "@cs/shared";

import type { CalendarEvent } from "../../components/events/events";
import { placementForRecord } from "../data/open-data";
import { buildContributorRegionMap, scoreRegionContributors } from "../leaderboard/contributors";

export interface RegionCounts {
  startups: number;
  investors: number;
  angelInvestors: number;
  sponsors: number;
  mentors: number;
  contributors: number;
  events: number;
  resources: number;
}

export interface RegionExtraCollections {
  angelInvestors?: readonly AngelInvestorEntry[];
  sponsors?: readonly SponsorEntry[];
  mentors?: readonly MentorEntry[];
  contributors?: readonly ContributorEntry[];
  contributorRegions?: ReadonlyMap<string, RegionId> | readonly ContributorRegionOptIn[];
}

export interface RegionActivity extends RegionCounts {
  id: RegionId;
  rank: number;
  score: number;
  contributorLinesChanged: number;
  /** score as a share of the leader's, 0 to 1 (1 for the leader; 0 when every score is 0). */
  shareOfLeader: number;
  siteUrl: string;
  repoUrl: string;
  boardUrl: string;
  mcpUrl: string;
}

export const ACTIVITY_FORMULA =
  "Score = Startups + Investment Firms + Angel Investors + Sponsors + Mentors + Contributors + Upcoming Events + Non-Investor Resources";

function resolveContributorRegionMap(
  input?: ReadonlyMap<string, RegionId> | readonly ContributorRegionOptIn[],
): ReadonlyMap<string, RegionId> {
  if (!input) return new Map();
  if (input instanceof Map) return input;
  return buildContributorRegionMap(input as readonly ContributorRegionOptIn[]);
}

/** Lines changed (|additions| + |deletions|) for opted-in contributors in a region. */
export function regionContributorLines(region: RegionId, extra?: RegionExtraCollections): number {
  if (!extra?.contributors || !extra.contributorRegions) return 0;
  return scoreRegionContributors(region, extra.contributors, resolveContributorRegionMap(extra.contributorRegions)).linesChanged;
}

/** A name as a dedup key: case, spacing and punctuation collapsed. */
export function nameKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Normalized HTTP(S) URL key: lowercase host without leading www. plus pathname without trailing slash. */
export function normalizeUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (!host) return null;
    const path = parsed.pathname.replace(/\/+$/, "");
    return `${host}${path}`;
  } catch {
    return null;
  }
}

export interface DedupeInvestorsResult {
  firms: Investor[];
  extraCards: OpenResourceCard[];
  total: number;
}

/**
 * Investors in one place (`RegionId` or `"elsewhere"`): verified directory firms
 * plus active `investor`-type Startup Resources cards, deduplicated by both
 * normalized name and canonical website URL so firm aliases count once.
 */
export function dedupeRegionInvestors(
  region: PlaceRegion,
  investors: readonly Investor[],
  cards: readonly OpenResourceCard[],
  regions?: readonly Region[],
): DedupeInvestorsResult {
  const firms: Investor[] = [];
  const seenFirmIds = new Set<string>();
  const seenNames = new Set<string>();
  const seenUrls = new Set<string>();

  for (const inv of investors) {
    if (seenFirmIds.has(inv.id)) continue;
    seenFirmIds.add(inv.id);
    seenNames.add(nameKey(inv.name));
    const url = normalizeUrl(inv.website);
    if (url) seenUrls.add(url);
    if (placementForRecord({ id: inv.id, region: inv.region, city: inv.hq_city, lat: inv.lat, lon: inv.lon }, regions).region === region) {
      firms.push(inv);
    }
  }

  const extraCards: OpenResourceCard[] = [];
  for (const c of cards) {
    if (c.type !== "investor") continue;
    if (placementForRecord({ id: c.id, city: c.city, lat: c.lat, lon: c.lon }, regions).region !== region) continue;
    const nk = nameKey(c.name);
    const uk = normalizeUrl(c.url);
    if (seenNames.has(nk) || (uk && seenUrls.has(uk))) continue;
    seenNames.add(nk);
    if (uk) seenUrls.add(uk);
    extraCards.push(c);
  }

  return { firms, extraCards, total: firms.length + extraCards.length };
}

/** Unified deduped investor count for one region (or `"elsewhere"`). */
export function countRegionInvestors(
  region: PlaceRegion,
  investors: readonly Investor[],
  cards: readonly OpenResourceCard[],
  regions?: readonly Region[],
): number {
  return dedupeRegionInvestors(region, investors, cards, regions).total;
}

/** Counts for one region from the canonical collections. */
export function regionCounts(
  region: RegionId,
  board: readonly Company[],
  investors: readonly Investor[],
  cards: readonly OpenResourceCard[],
  events: readonly CalendarEvent[],
  regions?: readonly Region[],
  extra?: RegionExtraCollections,
): RegionCounts {
  const startups = board.filter((c) => placementForRecord({ id: c.id, region: c.corridor, city: c.hq_city, lat: c.lat, lon: c.lon }, regions).region === region).length;
  const investorCount = countRegionInvestors(region, investors, cards, regions);
  const angelInvestorCount = (extra?.angelInvestors ?? []).filter(
    (a) => placementForRecord({ id: a.id, region: a.region, city: a.hq_city, lat: a.lat, lon: a.lon }, regions).region === region,
  ).length;
  const sponsorCount = (extra?.sponsors ?? []).filter(
    (s) => placementForRecord({ id: s.id, region: s.region, city: s.hq_city, lat: s.lat, lon: s.lon }, regions).region === region,
  ).length;
  const mentorCount = (extra?.mentors ?? []).filter(
    (m) => placementForRecord({ id: m.id, region: m.region, city: m.hq_city, lat: m.lat, lon: m.lon }, regions).region === region,
  ).length;
  const contributorCount =
    extra?.contributors && extra.contributorRegions
      ? scoreRegionContributors(region, extra.contributors, resolveContributorRegionMap(extra.contributorRegions)).count
      : 0;
  const eventCount = events.filter(
    (e) => e.inPerson && placementForRecord({ id: e.id, region: e.region, location: e.location, lat: e.lat, lon: e.lon }, regions).region === region,
  ).length;
  const resourceCount = cards.filter((c) => c.type !== "investor" && placementForRecord({ id: c.id, city: c.city, lat: c.lat, lon: c.lon }, regions).region === region).length;
  return {
    startups,
    investors: investorCount,
    angelInvestors: angelInvestorCount,
    sponsors: sponsorCount,
    mentors: mentorCount,
    contributors: contributorCount,
    events: eventCount,
    resources: resourceCount,
  };
}

/** In-boundary vs surrounding-area count breakdown for one region. */
export function regionPlacementBreakdown(
  region: RegionId,
  board: readonly Company[],
  investors: readonly Investor[],
  cards: readonly OpenResourceCard[],
  events: readonly CalendarEvent[],
  regions?: readonly Region[],
  extra?: RegionExtraCollections,
): { inBoundary: RegionCounts; surrounding: RegionCounts } {
  const inBoundary: RegionCounts = { startups: 0, investors: 0, angelInvestors: 0, sponsors: 0, mentors: 0, contributors: 0, events: 0, resources: 0 };
  const surrounding: RegionCounts = { startups: 0, investors: 0, angelInvestors: 0, sponsors: 0, mentors: 0, contributors: 0, events: 0, resources: 0 };
  const add = (bucket: keyof RegionCounts, res: { region: PlaceRegion; placement?: string }) => {
    if (res.region !== region) return;
    if (res.placement === "surrounding") surrounding[bucket] += 1;
    else inBoundary[bucket] += 1;
  };
  for (const c of board) add("startups", placementForRecord({ id: c.id, region: c.corridor, city: c.hq_city, lat: c.lat, lon: c.lon }, regions));
  const dedupedInv = dedupeRegionInvestors(region, investors, cards, regions);
  for (const f of dedupedInv.firms) add("investors", placementForRecord({ id: f.id, region: f.region, city: f.hq_city, lat: f.lat, lon: f.lon }, regions));
  for (const c of dedupedInv.extraCards) add("investors", placementForRecord({ id: c.id, city: c.city, lat: c.lat, lon: c.lon }, regions));
  for (const a of extra?.angelInvestors ?? []) add("angelInvestors", placementForRecord({ id: a.id, region: a.region, city: a.hq_city, lat: a.lat, lon: a.lon }, regions));
  for (const s of extra?.sponsors ?? []) add("sponsors", placementForRecord({ id: s.id, region: s.region, city: s.hq_city, lat: s.lat, lon: s.lon }, regions));
  for (const m of extra?.mentors ?? []) add("mentors", placementForRecord({ id: m.id, region: m.region, city: m.hq_city, lat: m.lat, lon: m.lon }, regions));
  // Contributors opt into a Region Games team without supplying physical coordinates or
  // addresses, so keep them in top-level counts.contributors rather than asserting
  // in-boundary or surrounding geographic placement.
  for (const c of cards) if (c.type !== "investor") add("resources", placementForRecord({ id: c.id, city: c.city, lat: c.lat, lon: c.lon }, regions));
  for (const e of events) {
    if (!e.inPerson) continue;
    const res = placementForRecord({ id: e.id, region: e.region, location: e.location, lat: e.lat, lon: e.lon }, regions);
    const hasCoords = typeof e.lat === "number" && Number.isFinite(e.lat) && typeof e.lon === "number" && Number.isFinite(e.lon);
    const explicit = e.placement === "inside" || e.placement === "surrounding" ? e.placement : undefined;
    const placement = !hasCoords && explicit && (!e.region || res.region === e.region) ? explicit : res.placement;
    add("events", { region: res.region, placement });
  }
  return { inBoundary, surrounding };
}

/** The seven regions ranked #1 to #7 by activity, deterministic at every tie. */
export function rankRegions(
  regions: readonly Region[],
  countsFor: (id: RegionId) => RegionCounts,
  contributorLinesFor?: (id: RegionId) => number,
): RegionActivity[] {
  const rows = regions.map((r) => {
    const counts = countsFor(r.id);
    const score =
      counts.startups +
      counts.investors +
      counts.angelInvestors +
      counts.sponsors +
      counts.mentors +
      counts.contributors +
      counts.events +
      counts.resources;
    const contributorLinesChanged = contributorLinesFor ? contributorLinesFor(r.id) : 0;
    const meta = REGION_META[r.id];
    return {
      id: r.id,
      ...counts,
      score,
      contributorLinesChanged,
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
      b.angelInvestors - a.angelInvestors ||
      b.sponsors - a.sponsors ||
      b.mentors - a.mentors ||
      b.contributors - a.contributors ||
      b.contributorLinesChanged - a.contributorLinesChanged ||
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
