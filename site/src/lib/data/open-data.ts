// Pure shaping for the open-data files beside /data/resources.json:
// companies.json, events.json, guides.json and regions.json. No Astro imports:
// the endpoint files under src/pages/data/ load the collections and pass them
// in, and test/unit/mcp/open-data.test.ts runs these in plain Node. The /mcp
// Worker reads the files back (worker/mcp/data.ts).
import {
  moonshotProjectLinks,
  type AngelInvestorEdition,
  type AngelInvestorEntry,
  type Company,
  type ContributorEntry,
  type ContributorRegionOptIn,
  type EconDevEdition,
  type EconDevEntry,
  type Investor,
  type InvestorEdition,
  type MentorEdition,
  type MentorEntry,
  type OpenAngelInvestor,
  type OpenCompany,
  type OpenEconDev,
  type OpenEvent,
  type OpenGuide,
  type OpenInvestor,
  type OpenMentor,
  type OpenRegion,
  type OpenResourceCard,
  type OpenSponsor,
  type PlaceRegion,
  type Region,
  type RegionId,
  type SponsorEdition,
  type SponsorEntry,
} from "@cs/shared";

import type { CalendarEvent } from "../../components/events/events";
import type { BoardRow } from "../leaderboard/board";
import {
  ACTIVITY_FORMULA,
  rankRegions,
  regionContributorLines,
  regionCounts,
  regionPlacementBreakdown,
} from "../regions/activity";
import { assignRegionPlacement, cityKey, ELSEWHERE, NOT_CITIES, regionForCity, type AssignRegionInput, type PlacementKind } from "../regions/match";

const byId = <T extends { id: string }>(a: T, b: T) => a.id.localeCompare(b.id);

function geoFields(r: { address?: string | null; lat?: number | null; lon?: number | null; geo_source?: string | null }) {
  const out: { address?: string; lat?: number; lon?: number; geo_source?: string } = {};
  if (typeof r.address === "string" && r.address.trim()) out.address = r.address;
  if (typeof r.lat === "number" && Number.isFinite(r.lat) && typeof r.lon === "number" && Number.isFinite(r.lon)) {
    out.lat = r.lat;
    out.lon = r.lon;
  }
  if (typeof r.geo_source === "string" && r.geo_source.trim()) out.geo_source = r.geo_source;
  return out;
}

function locationCityHint(location: string | null | undefined, regions?: readonly Region[]): string {
  if (!location) return "";
  const parts = location.split(",").reverse();
  for (const part of parts) {
    if (regionForCity(part, regions) !== ELSEWHERE) {
      return part.trim();
    }
  }
  return "";
}

export function placementForRecord(
  input: AssignRegionInput & { location?: string | null },
  regions?: readonly Region[],
): { region: PlaceRegion; placement: PlacementKind; distance_km?: number } {
  const resolvedInput: AssignRegionInput =
    !input.city && input.location
      ? { ...input, city: locationCityHint(input.location, regions) }
      : input;
  const res = assignRegionPlacement(resolvedInput, regions);
  const mapped: PlaceRegion = res.region === "statewide" ? ELSEWHERE : res.region;
  return {
    region: mapped,
    placement: res.placement,
    ...(typeof res.distanceKm === "number" ? { distance_km: res.distanceKm } : {}),
  };
}

/** One JSON response, the way resources.json.ts answers. */
export function jsonFile(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

/** The Leaderboard's honorees, one per company, sorted by id. */
export function openCompanies(rows: readonly BoardRow[], regions?: readonly Region[]): OpenCompany[] {
  return rows
    .map(({ company, groups }) => ({
      ...company,
      ...geoFields(company),
      groups,
      ...placementForRecord({ id: company.id, region: company.corridor, city: company.hq_city, lat: company.lat, lon: company.lon }, regions),
    }))
    .sort(byId);
}

/** The listed investors, one per firm, sorted by id. Each entry's group is its edition group, or the edition title when ungrouped. */
export function openInvestors(
  investors: readonly Investor[],
  editions: readonly InvestorEdition[],
  regions?: readonly Region[],
): OpenInvestor[] {
  const groups = new Map<string, string[]>();
  for (const edition of editions) {
    for (const entry of edition.entries) {
      const group = entry.group ?? edition.title;
      const list = groups.get(entry.investor) ?? [];
      if (!list.includes(group)) list.push(group);
      groups.set(entry.investor, list);
    }
  }
  return investors
    .map((investor) => ({
      ...investor,
      ...geoFields(investor),
      groups: groups.get(investor.id) ?? [],
      ...placementForRecord({ id: investor.id, region: investor.region, city: investor.hq_city, lat: investor.lat, lon: investor.lon }, regions),
    }))
    .sort(byId);
}

/** The listed individual Colorado angel investors, sorted by id. */
export function openAngelInvestors(
  angels: readonly AngelInvestorEntry[],
  editions: readonly AngelInvestorEdition[],
  regions?: readonly Region[],
): OpenAngelInvestor[] {
  const groups = new Map<string, string[]>();
  for (const edition of editions) {
    for (const entry of edition.entries) {
      const group = entry.group ?? edition.title;
      const list = groups.get(entry.angel) ?? [];
      if (!list.includes(group)) list.push(group);
      groups.set(entry.angel, list);
    }
  }
  return angels
    .map((angel) => ({
      ...angel,
      ...geoFields(angel),
      groups: groups.get(angel.id) ?? [],
      ...placementForRecord(
        { id: angel.id, region: angel.region, city: angel.hq_city, lat: angel.lat, lon: angel.lon },
        regions,
      ),
    }))
    .sort(byId);
}

/** The listed community sponsors, one per organization, sorted by id. */
export function openSponsors(
  sponsors: readonly SponsorEntry[],
  editions: readonly SponsorEdition[],
  regions?: readonly Region[],
): OpenSponsor[] {
  const groups = new Map<string, string[]>();
  for (const edition of editions) {
    for (const entry of edition.entries) {
      const group = entry.group ?? edition.title;
      const list = groups.get(entry.sponsor) ?? [];
      if (!list.includes(group)) list.push(group);
      groups.set(entry.sponsor, list);
    }
  }
  return sponsors
    .map((sponsor) => ({
      ...sponsor,
      ...geoFields(sponsor),
      groups: groups.get(sponsor.id) ?? [],
      ...placementForRecord(
        { id: sponsor.id, region: sponsor.region, city: sponsor.hq_city, lat: sponsor.lat, lon: sponsor.lon },
        regions,
      ),
    }))
    .sort(byId);
}

/** The listed community mentors, one per organization, sorted by id. */
export function openMentors(
  mentors: readonly MentorEntry[],
  editions: readonly MentorEdition[],
  regions?: readonly Region[],
): OpenMentor[] {
  const groups = new Map<string, string[]>();
  for (const edition of editions) {
    for (const entry of edition.entries) {
      const group = entry.group ?? edition.title;
      const list = groups.get(entry.mentor) ?? [];
      if (!list.includes(group)) list.push(group);
      groups.set(entry.mentor, list);
    }
  }
  return mentors
    .map((mentor) => ({
      ...mentor,
      ...geoFields(mentor),
      groups: groups.get(mentor.id) ?? [],
      ...placementForRecord(
        { id: mentor.id, region: mentor.region, city: mentor.hq_city, lat: mentor.lat, lon: mentor.lon },
        regions,
      ),
    }))
    .sort(byId);
}

/** Resolves placement for an Economic Development record while preserving statewide placement. */
export function econDevPlacement(
  org: Pick<EconDevEntry, "id" | "region" | "hq_city" | "lat" | "lon">,
  regions?: readonly Region[],
): { region: PlaceRegion; placement: PlacementKind; distance_km?: number } {
  const omitElsewhere = org.region === ELSEWHERE && NOT_CITIES.has(cityKey(org.hq_city));
  return placementForRecord(
    { id: org.id, region: omitElsewhere ? undefined : org.region, city: org.hq_city, lat: org.lat, lon: org.lon },
    regions,
  );
}

/** Economic Development & SBDC organizations, sorted by id with region placement. */
export function openEconDev(
  orgs: readonly EconDevEntry[],
  editions: readonly EconDevEdition[],
  regions?: readonly Region[],
): OpenEconDev[] {
  const groups = new Map<string, string[]>();
  for (const edition of editions) {
    for (const entry of edition.entries) {
      const group = entry.group ?? edition.title;
      const list = groups.get(entry.org) ?? [];
      if (!list.includes(group)) list.push(group);
      groups.set(entry.org, list);
    }
  }
  return orgs
    .map((org) => ({
      ...org,
      ...geoFields(org),
      groups: groups.get(org.id) ?? [],
      ...econDevPlacement(org, regions),
    }))
    .sort(byId);
}

/**
 * The region of an event's location, read part by part from the end: "Junkyard
 * Social Club, 2525 Frontier Ave, Boulder, CO 80301, USA" finds Boulder. A
 * location with no listed city, or none at all, is "elsewhere".
 */
export function placeRegion(location: string | null, regions?: readonly Region[]): PlaceRegion {
  if (!location) return ELSEWHERE;
  for (const part of location.split(",").reverse()) {
    const region = regionForCity(part, regions);
    if (region !== ELSEWHERE) return region;
  }
  return ELSEWHERE;
}

/** Upcoming events as the calendar page lists them, each with its region. */
export function openEvents(events: readonly CalendarEvent[], regions?: readonly Region[]): OpenEvent[] {
  return events.map((e) => {
    const hasCoords = typeof e.lat === "number" && Number.isFinite(e.lat) && typeof e.lon === "number" && Number.isFinite(e.lon);
    const resolved = !e.inPerson
      ? { region: ELSEWHERE as PlaceRegion, placement: "statewide" as const }
      : placementForRecord(
          {
            id: e.id,
            region: e.region,
            location: e.location,
            lat: e.lat,
            lon: e.lon,
            online: !hasCoords && !e.location,
          },
          regions,
        );
    return {
      id: e.id,
      title: e.title,
      start: e.start,
      end: e.end,
      allDay: e.allDay,
      location: e.location,
      url: e.url,
      inPerson: e.inPerson,
      ...geoFields(e),
      ...resolved,
      ...(e.placement !== undefined && (!hasCoords || resolved.placement === undefined) ? { placement: e.placement } : {}),
      ...(e.distance_km !== undefined && resolved.distance_km === undefined ? { distance_km: e.distance_km } : {}),
    };
  });
}

/** A guide's row: a city guide takes its city's region, a topic guide is statewide. */
export function openGuide(
  g: { slug: string; title: string; description: string; path: string; answer: string },
  city: string | undefined,
  regions?: readonly Region[],
): OpenGuide {
  return {
    id: g.slug,
    title: g.title,
    description: g.description,
    url: g.path,
    answer: g.answer,
    region: city ? regionForCity(city, regions) : ELSEWHERE,
  };
}

/** Inputs the enrichment pass needs: the canonical collections the counts read. */
export interface RegionActivityInputs {
  board: readonly Company[];
  investors: readonly Investor[];
  angelInvestors?: readonly AngelInvestorEntry[];
  sponsors?: readonly SponsorEntry[];
  mentors?: readonly MentorEntry[];
  contributors?: readonly ContributorEntry[];
  contributorRegions?: ReadonlyMap<string, RegionId> | readonly ContributorRegionOptIn[];
  events: readonly CalendarEvent[];
  /** Geography per region from data/geo/regions.geojson (area, span, roads). */
  geography?: (id: Region["id"]) => { area_sq_mi: number; span_mi: number; vs_silicon_valley: number; roads: string[] } | undefined;
  /** Build date for activity.asOf, YYYY-MM-DD. */
  asOf?: string;
}

/**
 * The regions in display order, each with the resources whose city maps to
 * it. With `activity` given, each row also carries the Activity Leaderboard's
 * counts, rank, standalone site and geography, so /data/regions.json is the
 * one open file a reader needs for the game.
 */
export function openRegions(regions: readonly Region[], cards: readonly OpenResourceCard[], activity?: RegionActivityInputs): OpenRegion[] {
  const extra = {
    angelInvestors: activity?.angelInvestors,
    sponsors: activity?.sponsors,
    mentors: activity?.mentors,
    contributors: activity?.contributors,
    contributorRegions: activity?.contributorRegions,
  };
  const countsBy = new Map(
    regions.map((r) => [r.id, regionCounts(r.id, activity?.board ?? [], activity?.investors ?? [], cards, activity?.events ?? [], regions, extra)]),
  );
  const ranked = rankRegions(
    regions,
    (id) => countsBy.get(id)!,
    (id) => regionContributorLines(id, extra),
  );
  const rankBy = new Map(ranked.map((row) => [row.id, row]));
  return regions.map((r) => {
    const base: OpenRegion = {
      id: r.id,
      name: r.name,
      summary: r.summary,
      url: `/regions/${r.id}/`,
      cities: [...r.cities],
      nearby: [...r.nearby],
      resources: cards
        .filter((c) => placementForRecord({ id: c.id, city: c.city, lat: c.lat, lon: c.lon }, regions).region === r.id)
        .map((c) => c.id)
        .sort(),
      ...(r.project
        ? {
            project: {
              slug: r.project.slug,
              name: r.project.name,
              summary: r.project.summary,
              license: r.project.license,
              ...moonshotProjectLinks(r.project),
            },
          }
        : {}),
    };
    if (!activity) return base;
    const row = rankBy.get(r.id)!;
    const breakdown = regionPlacementBreakdown(r.id, activity.board, activity.investors, cards, activity.events, regions, extra);
    const geo = activity.geography?.(r.id);
    return {
      ...base,
      siteUrl: row.siteUrl,
      repoUrl: row.repoUrl,
      boardUrl: row.boardUrl,
      mcpUrl: row.mcpUrl,
      counts: {
        startups: row.startups,
        investors: row.investors,
        angelInvestors: row.angelInvestors,
        sponsors: row.sponsors,
        mentors: row.mentors,
        contributors: row.contributors,
        contributorLinesChanged: row.contributorLinesChanged,
        events: row.events,
        resources: row.resources,
        inBoundary: breakdown.inBoundary,
        surrounding: breakdown.surrounding,
      },
      activity: {
        score: row.score,
        rank: row.rank,
        totalRegions: regions.length,
        formula: ACTIVITY_FORMULA,
        asOf: activity.asOf ?? new Date().toISOString().slice(0, 10),
      },
      ...(geo
        ? {
            geography: {
              areaSqMi: geo.area_sq_mi,
              spanMi: geo.span_mi,
              vsSiliconValley: geo.vs_silicon_valley,
              roads: [...geo.roads],
            },
          }
        : {}),
    };
  });
}
