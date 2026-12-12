// GET /data/sponsor-leaderboard.json: the community sponsor directory, one
// record per sponsor, sorted by id, each with its edition groups and region.
// The keeper MCP servers read it through the ASSETS binding (worker/mcp/data.ts).
import { getCollection } from "astro:content";

import { jsonFile, openSponsors } from "../../lib/data/open-data";

export async function GET() {
  const sponsors = (await getCollection("sponsorLeaderboard")).map((e) => e.data);
  const editions = (await getCollection("sponsorEditions")).map((e) => e.data);
  return jsonFile(openSponsors(sponsors, editions));
}
