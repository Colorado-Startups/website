// GET /investors/index.md: the Markdown twin of /investors/.
import { type PlaceRegion } from "@cs/shared";
import type { APIContext } from "astro";
import { getCollection } from "astro:content";

import { activeGeoCards } from "../../components/canvas/canvas-data";
import { cityLabel } from "../../components/canvas/labels";
import { placementForRecord } from "../../lib/data/open-data";
import { dedupeRegionInvestors } from "../../lib/regions/activity";
import { markdownResponse } from "../../lib/regions/markdown";
import { ELSEWHERE, REGIONS } from "../../lib/regions/match";

export async function GET({ site }: APIContext) {
  const link = (path: string) => new URL(path, site!).href;
  const investors = (await getCollection("investors")).map((e) => e.data);
  const cards = await activeGeoCards();
  const placeIds: PlaceRegion[] = [...REGIONS.map((r) => r.id), ELSEWHERE];
  const extraRows = placeIds
    .flatMap((id) => dedupeRegionInvestors(id, investors, cards, REGIONS).extraCards.map((card) => ({ ...card, region: id })))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  const rows = investors
    .map((inv) => ({
      ...inv,
      region: placementForRecord({ id: inv.id, region: inv.region, city: inv.hq_city, lat: inv.lat, lon: inv.lon }, REGIONS).region,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  const lines = [
    "# Colorado Investment Firms",
    "",
    `Every verified investment firm Colorado Startups lists (${rows.length}), plus ${extraRows.length} additional ecosystem listings (${rows.length + extraRows.length} total after deduplication). Looking for individuals writing personal checks? See Angel Investors: ${link("/angel-investors/")}. The HTML directory filters by region: ${link("/investors/")}.`,
    "",
    "## Verified firms",
    "",
    "| Investor | Profile | City | Type | Stages | Region |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows.map((inv) => {
      const region = REGIONS.find((r) => r.id === inv.region)?.name ?? "Statewide or elsewhere";
      return `| [${inv.name}](${inv.website}) | ${link(`/investors/${inv.id}/`)} | ${inv.hq_city} | ${inv.investor_type} | ${inv.stages.join(", ")} | ${region} |`;
    }),
    "",
    "## Ecosystem investor listings",
    "",
    "| Listing | Canvas | City | Stage | Region |",
    "| --- | --- | --- | --- | --- |",
    ...extraRows.map((card) => {
      const region = REGIONS.find((r) => r.id === card.region)?.name ?? "Statewide or elsewhere";
      return `| [${card.name}](${card.url}) | ${link(`/ecosystem-canvas/#r-${card.id}`)} | ${cityLabel(card.city)} | ${card.stage} | ${region} |`;
    }),
    "",
    `Open data: ${link("/data/investors.json")}.`,
  ];
  return markdownResponse(lines.join("\n"));
}
