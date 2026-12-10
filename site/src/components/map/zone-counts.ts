// Each region's four counts for the home map's zones (step W2), read at build
// time: its Leaderboard companies, its listed investors, its events in the
// next 7 days and its Startup Resources. Nothing is counted by hand here. Each
// count is the site's own counter, called the way the page that shows it calls
// it:
//   companies  honoreesIn() over buildBoard(), as /regions/<id>/ tallies them
//              (RegionHonorees.astro);
//   investors  data/investors/firms plus investor-type resource cards, deduped
//              by normalized name (activity.ts);
//   resources  inRegion() over activeCards(), as /regions/<id>/ tallies them
//              (RegionResources.astro);
//   events     upcomingEvents() and placeRegion(), as /data/events.json gives
//              each event its region, kept to those that start in the next
//              seven days (startsWithinWeek in list-filter.ts, the rule the
//              /event-calendar/ "Next 7 days" filter applies on the visitor's
//              clock).
// Regions come back in REGIONS order, the data's fixed order: regions are
// equals, so nothing here sorts them by a count.
import type { RegionId } from "@cs/shared";
import { getCollection } from "astro:content";

import { activeCards } from "../canvas/canvas-data";
import { SNAPSHOT, startsAt, upcomingEvents } from "../events/events";
import { startsWithinWeek, WEEK_MS } from "../events/list-filter";
import { placeRegion } from "../../lib/data/open-data";
import { buildBoard, latestEdition } from "../../lib/leaderboard/board";
import { nameKey } from "../../lib/regions/activity";
import { REGIONS, regionForCity } from "../../lib/regions/match";
import { honoreesIn, inRegion } from "../../lib/regions/page";

/** "Next 7 days": events that have not ended and start within seven days of the build. */
export { WEEK_MS };

export interface ZoneCounts {
  id: RegionId;
  name: string;
  companies: number;
  investors: number;
  events: number;
  resources: number;
}

/** Each count's label, in the order the map's cards and the list beside it show them. */
export const COUNT_LABELS = [
  ["companies", "Leaderboard companies"],
  ["investors", "Listed investors"],
  ["events", "Events, next 7 days"],
  ["resources", "Startup Resources"],
] as const satisfies readonly (readonly [keyof Omit<ZoneCounts, "id" | "name">, string])[];

export async function zoneCounts(now = new Date()): Promise<ZoneCounts[]> {
  const regions = [...REGIONS];
  const cards = await activeCards();
  const companies = (await getCollection("companies")).map((e) => e.data);
  const edition = latestEdition((await getCollection("editions")).map((e) => e.data));
  const board = edition ? buildBoard(edition, companies).map((row) => row.company) : [];
  const investors = (await getCollection("investors")).map((e) => e.data);
  const week = upcomingEvents(SNAPSHOT, now).filter((e) => startsWithinWeek(startsAt(e), now.getTime()));
  return regions.map((r) => {
    // The investors count is the Activity Leaderboard's, so the map card and
    // the game never disagree: firms and investor-type cards, deduplicated.
    const names = new Set(
      investors.filter((inv) => regionForCity(inv.hq_city, regions) === r.id).map((inv) => nameKey(inv.name)),
    );
    for (const c of cards) {
      if (c.type === "investor" && regionForCity(c.city, regions) === r.id) names.add(nameKey(c.name));
    }
    return {
      id: r.id,
      name: r.name,
      companies: honoreesIn(r.id, board, regions).length,
      investors: names.size,
      events: week.filter((e) => placeRegion(e.location, regions) === r.id).length,
      resources: inRegion(r.id, cards, (c) => c.city, regions).length,
    };
  });
}
