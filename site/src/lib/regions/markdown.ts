// The Markdown twins of the region and directory pages (step AEO): the same
// facts as the HTML, in text/markdown, so an agent that asks for Markdown
// reads one pass instead of parsing the page. Pure shaping, no Astro imports:
// the endpoints load collections and pass data in.
import { moonshotProjectLinks, REGION_META, type Region } from "@cs/shared";

import type { RegionActivity } from "./activity";
import { ACTIVITY_FORMULA } from "./activity";

export interface MarkdownGeo {
  area_sq_mi: number;
  span_mi: number;
  vs_silicon_valley: number;
  roads: string[];
}

function regionMd(r: Region, row: RegionActivity | undefined, geo: MarkdownGeo | undefined, link: (path: string) => string): string {
  const meta = REGION_META[r.id];
  const projectLinks = r.project ? moonshotProjectLinks(r.project) : undefined;
  const lines = [
    `## ${r.name}`,
    "",
    r.summary,
    "",
    `Core cities: ${r.cities.join(", ")}.`,
    r.nearby.length > 0 ? `Nearby towns: ${r.nearby.join(", ")}.` : "",
    row
      ? `Activity rank: #${row.rank} of ${Object.keys(REGION_META).length}, score ${row.score} (startups ${row.startups}, investors ${row.investors}, angels ${row.angelInvestors}, sponsors ${row.sponsors}, mentors ${row.mentors}, contributors ${row.contributors}, events ${row.events}, resources ${row.resources}).`
      : "",
    geo ? `Size: ${geo.area_sq_mi} sq mi, ${geo.vs_silicon_valley}x Silicon Valley's US-101 and I-280 loop. Boundary roads: ${geo.roads.join(", ")}.` : "",
    "",
    `- Region page: ${link(`/regions/${r.id}/`)}`,
    `- Standalone site: https://${meta.domain}`,
    `- GitHub repo: https://github.com/${meta.repo}`,
    `- Project board: https://github.com/orgs/Colorado-Startups/projects/${meta.boardNumber}`,
    `- MCP server: https://${meta.domain}/mcp`,
    ...(r.project && projectLinks
      ? [
          `- Open-source moonshot project (${r.project.name}): ${projectLinks.repoUrl}`,
          `- Moonshot project board: ${projectLinks.boardUrl}`,
          `- Moonshot discussions: ${projectLinks.discussionsUrl}`,
          ...(projectLinks.viewerUrl ? [`- Moonshot live viewer: ${projectLinks.viewerUrl}`] : []),
        ]
      : []),
    "",
  ];
  return lines.filter((l) => l !== "").join("\n");
}

/** /regions/index.md: every region, the leaderboard first. */
export function regionsMarkdown(
  regions: readonly Region[],
  ranked: readonly RegionActivity[],
  geoFor: (id: Region["id"]) => MarkdownGeo | undefined,
  link: (path: string) => string,
): string {
  const byId = new Map(ranked.map((row) => [row.id, row]));
  const lines = [
    "# Colorado Startups regions",
    "",
    `Colorado Startups gathers founders in seven regions across Colorado: ${regions.map((r) => r.name).join(", ")}.`,
    "",
    "## The Activity Leaderboard",
    "",
    `${ACTIVITY_FORMULA}. Activity reflects current open-data listings across coloradostartups.org, not intrinsic regional worth.`,
    "",
    "| Rank | Region | Score | Startups | Investors | Angels | Sponsors | Mentors | Contributors | Events | Resources | vs Silicon Valley |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...ranked.map((row) => {
      const geo = geoFor(row.id);
      const name = regions.find((r) => r.id === row.id)?.name ?? row.id;
      return `| #${row.rank} | ${name} | ${row.score} | ${row.startups} | ${row.investors} | ${row.angelInvestors} | ${row.sponsors} | ${row.mentors} | ${row.contributors} | ${row.events} | ${row.resources} | ${geo ? `${geo.vs_silicon_valley}x` : ""} |`;
    }),
    "",
    ...regions.map((r) => regionMd(r, byId.get(r.id), geoFor(r.id), link)),
  ];
  return lines.join("\n");
}

/** /regions/<id>/index.md: one region. */
export function regionMarkdown(r: Region, row: RegionActivity | undefined, geo: MarkdownGeo | undefined, link: (path: string) => string): string {
  return [`# ${r.name}`, "", regionMd(r, row, geo, link)].join("\n");
}

export function markdownResponse(md: string): Response {
  return new Response(md, { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
}
