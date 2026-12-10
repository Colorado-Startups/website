// GET /investors/index.md: the Markdown twin of /investors/.
import type { APIContext } from "astro";
import { getCollection } from "astro:content";

import { markdownResponse } from "../../lib/regions/markdown";
import { REGIONS, regionForCity } from "../../lib/regions/match";

export async function GET({ site }: APIContext) {
  const link = (path: string) => new URL(path, site!).href;
  const investors = (await getCollection("investors")).map((e) => e.data);
  const rows = investors
    .map((inv) => ({ ...inv, region: regionForCity(inv.hq_city, REGIONS) }))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  const lines = [
    "# Colorado startup investors",
    "",
    `Every verified investor firm Colorado Startups lists (${rows.length}). The HTML directory filters by region: ${link("/investors/")}.`,
    "",
    "| Investor | Profile | City | Type | Stages | Region |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows.map((inv) => {
      const region = REGIONS.find((r) => r.id === inv.region)?.name ?? "Statewide or elsewhere";
      return `| [${inv.name}](${inv.website}) | ${link(`/investors/${inv.id}/`)} | ${inv.hq_city} | ${inv.investor_type} | ${inv.stages.join(", ")} | ${region} |`;
    }),
    "",
    `Open data: ${link("/data/investors.json")}.`,
  ];
  return markdownResponse(lines.join("\n"));
}
