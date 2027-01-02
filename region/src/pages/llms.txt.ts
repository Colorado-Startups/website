import type { APIRoute } from "astro";
import { join } from "node:path";
import { loadSite } from "../site.ts";

export const GET: APIRoute = () => {
  const site = loadSite(join(process.cwd(), ".."), process.env.CS_SITE_ID ?? "neuron-basin");
  const base = `https://${site.domain}`;
  const body = [
    `# ${site.name}`,
    "",
    `> Regional startup ecosystem site for ${site.name}, part of Colorado Startups (https://coloradostartups.org).`,
    "",
    "## Surfaces",
    `- [Startups](${base}/startups/): Regional startups and statewide leaderboard`,
    `- [Investors](${base}/investors/): Active investment firms and funds in ${site.name}`,
    `- [Angels](${base}/angel-investors/): Publicly self-disclosed individual angel investors in ${site.name}`,
    `- [Sponsors](${base}/sponsors/): Community sponsors`,
    `- [Mentors](${base}/mentors/): Community mentors`,
    `- [Agencies](https://coloradostartups.org/economic-development/): Statewide SBDCs, state programs, and economic development agencies`,
    `- [Resources](${base}/resources/): Ecosystem resources, grants, and programs`,
    `- [Events](${base}/events/): Upcoming startup events`,
    `- [3D Map](${base}/map/): Interactive 3D regional map`,
    `- [Community](${base}/community/): Founders Guild Hall, Slack (/join/slack/), Colympus app, and Level 0 to Level 5 progression`,
    `- [Search](${base}/search/): Site-wide search across all 8 Colorado Startups sites`,
    `- [Connect your AI](${base}/ai/): OAuth 2.1 MCP server at ${base}/mcp (free Colorado Startups account required; public HTML, /data/*.json, and /llms.txt stay open without login)`,
    `- [MCP Server Card](${base}/mcp/server-card): SEP-2127 discovery card for ${base}/mcp`,
    `- [API Catalog](${base}/.well-known/api-catalog): RFC 9727 linkset of the regional MCP server and JSON datasets`,
    `- [Agentic Resource Discovery](${base}/.well-known/ard.json): ARD v0.91 manifest for the regional and statewide MCP server cards`,
    `- [AI Catalog](${base}/.well-known/ai-catalog.json): AI Catalog 0.9 discovery index`,
    `- [About](${base}/about/): Local anchors and regional overview`,
    `- [Directory](${base}/directory/): Category summary counts`,
    `- [Sources](${base}/sources/): Open data feeds and CC0 attribution`,
    `- [Colympus App](https://coloradostartups.org/colympus/): Free ($0) desktop app and Colorado Startups Founders Guild`,
    `- [Join Slack](https://coloradostartups.org/join/slack/): Automated Slack invite and Startupers newsletter onboarding`,
    "",
    "## Open Data (CC0)",
    `- [Startups JSON](${base}/data/companies.json): Verified Colorado startups`,
    `- [Investors JSON](${base}/data/investors.json): Active investment firms and funds`,
    `- [Angels JSON](${base}/data/angel-investors.json): Individual angel investors`,
    `- [Sponsors JSON](${base}/data/sponsor-leaderboard.json): Community sponsors`,
    `- [Mentors JSON](${base}/data/mentor-leaderboard.json): Community mentors`,
    `- [Resources JSON](${base}/data/resources.json): Startup resources`,
    `- [Events JSON](${base}/data/events.json): Upcoming events`,
    `- [Regions JSON](${base}/data/regions.json): Regional boundaries and metadata`,
    `- [Anchors JSON](${base}/data/anchors.json): Verified regional ecosystem anchors`,
    "",
  ].join("\n");
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
