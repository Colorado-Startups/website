// GET /regions/index.md: the Markdown twin of /regions/.
import type { APIContext } from "astro";
import { getCollection } from "astro:content";

import { activeGeoCards } from "../../components/canvas/canvas-data";
import { SNAPSHOT, upcomingEvents } from "../../components/events/events";
import { buildBoard, latestEdition } from "../../lib/leaderboard/board";
import { CONTRIBUTOR_REGION_MAP, CONTRIBUTORS_SNAPSHOT } from "../../lib/leaderboard/contributors";
import { rankRegions, regionContributorLines, regionCounts } from "../../lib/regions/activity";
import { zoneById } from "../../lib/regions/colorado-geo";
import { markdownResponse, regionsMarkdown } from "../../lib/regions/markdown";
import { REGIONS } from "../../lib/regions/match";

export async function GET({ site }: APIContext) {
  const link = (path: string) => new URL(path, site!).href;
  const companies = (await getCollection("companies")).map((e) => e.data);
  const edition = latestEdition((await getCollection("editions")).map((e) => e.data));
  const board = edition ? buildBoard(edition, companies).map((row) => row.company) : [];
  const investors = (await getCollection("investors")).map((e) => e.data);
  const angelInvestors = (await getCollection("angelInvestors")).map((e) => e.data);
  const sponsors = (await getCollection("sponsorLeaderboard")).map((e) => e.data);
  const mentors = (await getCollection("mentorLeaderboard")).map((e) => e.data);
  const extra = {
    angelInvestors,
    sponsors,
    mentors,
    contributors: CONTRIBUTORS_SNAPSHOT.contributors,
    contributorRegions: CONTRIBUTOR_REGION_MAP,
  };
  const cards = await activeGeoCards();
  const events = upcomingEvents(SNAPSHOT, new Date());
  const ranked = rankRegions(
    REGIONS,
    (id) => regionCounts(id, board, investors, cards, events, REGIONS, extra),
    (id) => regionContributorLines(id, extra),
  );
  return markdownResponse(regionsMarkdown(REGIONS, ranked, (id) => zoneById(id).properties, link));
}
