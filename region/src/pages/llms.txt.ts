import type { APIRoute } from "astro";
import { join } from "node:path";
import { loadSite } from "../site.ts";

export const GET: APIRoute = () => {
  const site = loadSite(join(process.cwd(), ".."), process.env.CS_SITE_ID ?? "genome-basin");
  const base = `https://${site.domain}`;
  const body = [
    `# ${site.name}`,
    "",
    `Regional startup ecosystem site for ${site.name}, part of Colorado Startups (https://coloradostartups.org).`,
    "",
    "## Surfaces",
    `- Startups: ${base}/startups/`,
    `- Investors: ${base}/investors/`,
    `- Sponsors: ${base}/sponsors/`,
    `- Resources: ${base}/resources/`,
    `- Events: ${base}/events/`,
    `- 3D Map: ${base}/map/`,
    `- Community: ${base}/community/`,
    `- Search: ${base}/search/`,
    `- Connect your AI: ${base}/ai/ (MCP endpoint: ${base}/mcp)`,
    "",
    "## Open Data (CC0)",
    `- Startups: ${base}/data/companies.json`,
    `- Investors: ${base}/data/investors.json`,
    `- Sponsors: ${base}/data/sponsor-leaderboard.json`,
    `- Resources: ${base}/data/resources.json`,
    `- Events: ${base}/data/events.json`,
    `- Regions: ${base}/data/regions.json`,
    "",
  ].join("\n");
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
