// GET /angel-investors/index.md: the Markdown twin of /angel-investors/.
import { ANGEL_INVESTORS_JSON_PATH } from "@cs/shared";
import type { APIContext } from "astro";
import { getCollection } from "astro:content";

import { placementForRecord } from "../../lib/data/open-data";
import { markdownResponse } from "../../lib/regions/markdown";
import { REGIONS } from "../../lib/regions/match";

export async function GET({ site }: APIContext) {
  const link = (path: string) => new URL(path, site!).href;
  const angels = (await getCollection("angelInvestors")).map((e) => e.data);
  const rows = angels
    .map((angel) => ({
      ...angel,
      region: placementForRecord(
        { id: angel.id, region: angel.region, city: angel.hq_city, lat: angel.lat, lon: angel.lon },
        REGIONS,
      ).region,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.id.localeCompare(b.id, "en"));

  const lines = [
    "# Colorado Angel Investors",
    "",
    `Alphabetical directory of ${rows.length} publicly self-disclosed individual Colorado angel investors writing personal checks. For venture capital firms and funds, see Investment Firms: ${link("/investors/")}. The HTML directory filters by region, stage, and check size: ${link("/angel-investors/")}.`,
    "",
    "| Angel Investor | City | Affiliation | Stages | Region | LinkedIn |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows.map((angel) => {
      const region = REGIONS.find((r) => r.id === angel.region)?.name ?? "Statewide or elsewhere";
      const li = angel.linkedin ? `[LinkedIn](${angel.linkedin})` : "N/A";
      return `| [${angel.name}](${angel.website}) | ${angel.hq_city} | ${angel.firm_affiliation ?? "Independent"} | ${angel.stages.join(", ")} | ${region} | ${li} |`;
    }),
    "",
    `Open data: ${link(ANGEL_INVESTORS_JSON_PATH)}.`,
  ];
  return markdownResponse(lines.join("\n"));
}
