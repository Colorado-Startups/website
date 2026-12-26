// Each region's eight counts for the home map's zones and /regions/<id>/
// WhatsHere card, read at build time from the canonical collections each
// general page shows:
//   companies       honoreesIn() over buildBoard(), as /regions/<id>/ tallies them
//   investors       data/investors/firms plus investor-type resource cards, deduped
//   angelInvestors  data/angel-investors/angels by headquarters city
//   sponsors        data/sponsor-leaderboard/sponsors by city
//   mentors         data/mentor-leaderboard/mentors by city
//   contributors    opted-in public-repo contributors (data/contributor-leaderboard/regions.yaml)
//   events          upcomingEvents() in the next 7 days (startsWithinWeek)
//   resources       inRegion() over activeGeoCards(), as /regions/<id>/ tallies them
// Regions come back in REGIONS order, the data's fixed order: regions are
// equals, so nothing here sorts them by a count.
import type { RegionId } from "@cs/shared";
import { getCollection } from "astro:content";

import { activeGeoCards } from "../canvas/canvas-data";
import { SNAPSHOT, startsAt, upcomingEvents } from "../events/events";
import { startsWithinWeek, WEEK_MS } from "../events/list-filter";
import { placementForRecord } from "../../lib/data/open-data";
import { buildBoard, latestEdition } from "../../lib/leaderboard/board";
import {
  CONTRIBUTOR_REGION_MAP,
  CONTRIBUTORS_SNAPSHOT,
  scoreRegionContributors,
} from "../../lib/leaderboard/contributors";
import { countRegionInvestors } from "../../lib/regions/activity";
import { REGIONS } from "../../lib/regions/match";
import { honoreesIn, inRegion } from "../../lib/regions/page";

/** "Next 7 days": events that have not ended and start within seven days of the build. */
export { WEEK_MS };

export interface ZoneCounts {
  id: RegionId;
  name: string;
  companies: number;
  investors: number;
  angelInvestors: number;
  sponsors: number;
  mentors: number;
  contributors: number;
  events: number;
  resources: number;
}

/** Each count's label, in the order the map's cards and WhatsHere show them. */
export const COUNT_LABELS = [
  ["companies", "Startups"],
  ["investors", "Investment Firms"],
  ["angelInvestors", "Angel Investors"],
  ["sponsors", "Sponsors"],
  ["mentors", "Mentors"],
  ["contributors", "Contributors"],
  ["events", "Upcoming Events"],
  ["resources", "Resources"],
] as const satisfies readonly (readonly [keyof Omit<ZoneCounts, "id" | "name">, string])[];

export async function zoneCounts(now = new Date()): Promise<ZoneCounts[]> {
  const regions = [...REGIONS];
  const cards = await activeGeoCards();
  const companies = (await getCollection("companies")).map((e) => e.data);
  const edition = latestEdition((await getCollection("editions")).map((e) => e.data));
  const board = edition ? buildBoard(edition, companies).map((row) => row.company) : [];
  const investors = (await getCollection("investors")).map((e) => e.data);
  const angelInvestors = (await getCollection("angelInvestors")).map((e) => e.data);
  const sponsors = (await getCollection("sponsorLeaderboard")).map((e) => e.data);
  const mentors = (await getCollection("mentorLeaderboard")).map((e) => e.data);
  const week = upcomingEvents(SNAPSHOT, now).filter((e) => startsWithinWeek(startsAt(e), now.getTime()));
  return regions.map((r) => ({
    id: r.id,
    name: r.name,
    companies: honoreesIn(r.id, board, regions).length,
    investors: countRegionInvestors(r.id, investors, cards, regions),
    angelInvestors: angelInvestors.filter(
      (a) => placementForRecord({ id: a.id, region: a.region, city: a.hq_city, lat: a.lat, lon: a.lon }, regions).region === r.id,
    ).length,
    sponsors: sponsors.filter(
      (s) => placementForRecord({ id: s.id, region: s.region, city: s.hq_city, lat: s.lat, lon: s.lon }, regions).region === r.id,
    ).length,
    mentors: mentors.filter(
      (m) => placementForRecord({ id: m.id, region: m.region, city: m.hq_city, lat: m.lat, lon: m.lon }, regions).region === r.id,
    ).length,
    contributors: scoreRegionContributors(r.id, CONTRIBUTORS_SNAPSHOT.contributors, CONTRIBUTOR_REGION_MAP).count,
    events: week.filter((e) => e.inPerson && placementForRecord({ id: e.id, region: e.region, location: e.location, lat: e.lat, lon: e.lon }, regions).region === r.id).length,
    resources: inRegion(r.id, cards, (c) => c.city, regions).length,
  }));
}
