// GET /startups/index.md: the Markdown twin of /startups/.
import type { APIContext } from "astro";
import { getCollection } from "astro:content";

import { placementForRecord } from "../../lib/data/open-data";
import { buildBoard, latestEdition } from "../../lib/leaderboard/board";
import { markdownResponse } from "../../lib/regions/markdown";
import { REGIONS } from "../../lib/regions/match";

export async function GET({ site }: APIContext) {
  const link = (path: string) => new URL(path, site!).href;
  const companies = (await getCollection("companies")).map((e) => e.data);
  const edition = latestEdition((await getCollection("editions")).map((e) => e.data));
  const rows = (edition ? buildBoard(edition, companies).map((r) => r.company) : [])
    .map((c) => ({
      ...c,
      region: placementForRecord({ id: c.id, region: c.corridor, city: c.hq_city, lat: c.lat, lon: c.lon }, REGIONS).region,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  const lines = [
    "# Colorado startups",
    "",
    `The companies on Colorado's Leaderboard (${rows.length}). The HTML directory filters by region: ${link("/startups/")}. The ranked board: ${link("/leaderboard/")}.`,
    "",
    "| Startup | City | Sector | Region |",
    "| --- | --- | --- | --- |",
    ...rows.map((c) => {
      const region = REGIONS.find((r) => r.id === c.region)?.name ?? "Statewide or elsewhere";
      return `| [${c.name}](${c.website}) | ${c.hq_city} | ${c.sector} | ${region} |`;
    }),
    "",
    `Open data: ${link("/data/companies.json")}.`,
  ];
  return markdownResponse(lines.join("\n"));
}
