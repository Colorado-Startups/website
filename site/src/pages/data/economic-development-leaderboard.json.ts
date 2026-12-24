// GET /data/economic-development-leaderboard.json: Colorado SBDC centers,
// state programs, regional EDDs, and EDOs sorted by id with edition groups and region.
import { getCollection } from "astro:content";

import { jsonFile, openEconDev } from "../../lib/data/open-data";

export async function GET() {
  const orgs = (await getCollection("econDevLeaderboard")).map((e) => e.data);
  const editions = (await getCollection("econDevEditions")).map((e) => e.data);
  return jsonFile(openEconDev(orgs, editions));
}
