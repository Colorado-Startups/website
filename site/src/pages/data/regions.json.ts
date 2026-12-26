// GET /data/regions.json: the seven regions, their cities, the ids of the
// Startup Resources listings in each, and the Activity Leaderboard's counts,
// ranks and geography. The /mcp Worker reads it for the region tool, the
// region filter on resources and the regions_ranking tool (worker/mcp/data.ts).
import { getCollection } from "astro:content";

import { activeGeoCards } from "../../components/canvas/canvas-data";
import { SNAPSHOT, upcomingEvents } from "../../components/events/events";
import { jsonFile, openRegions } from "../../lib/data/open-data";
import { buildBoard, latestEdition } from "../../lib/leaderboard/board";
import { CONTRIBUTOR_REGION_MAP, CONTRIBUTORS_SNAPSHOT } from "../../lib/leaderboard/contributors";
import { zoneById } from "../../lib/regions/colorado-geo";
import { REGIONS } from "../../lib/regions/match";

export async function GET() {
  const cards = await activeGeoCards();
  const companies = (await getCollection("companies")).map((e) => e.data);
  const edition = latestEdition((await getCollection("editions")).map((e) => e.data));
  const board = edition ? buildBoard(edition, companies).map(({ company }) => company) : [];
  const investors = (await getCollection("investors")).map((e) => e.data);
  const angelInvestors = (await getCollection("angelInvestors")).map((e) => e.data);
  const sponsors = (await getCollection("sponsorLeaderboard")).map((e) => e.data);
  const mentors = (await getCollection("mentorLeaderboard")).map((e) => e.data);
  const events = upcomingEvents(SNAPSHOT, new Date());
  return jsonFile(
    openRegions(REGIONS, cards, {
      board,
      investors,
      angelInvestors,
      sponsors,
      mentors,
      contributors: CONTRIBUTORS_SNAPSHOT.contributors,
      contributorRegions: CONTRIBUTOR_REGION_MAP,
      events,
      geography: (id) => zoneById(id).properties,
    }),
  );
}
