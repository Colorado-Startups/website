import type { APIRoute } from "astro";
import { join } from "node:path";
import { loadSite } from "../../site.ts";

export const GET: APIRoute = () => {
  const site = loadSite(join(process.cwd(), ".."), process.env.CS_SITE_ID ?? "genome-basin");
  const base = `https://${site.domain}`;
  const doc = {
    specVersion: "0.91",
    entries: [
      {
        identifier: `urn:air:${site.domain}:mcp:${site.region}`,
        displayName: `${site.name} MCP`,
        type: "application/mcp-server-card+json",
        url: `${base}/mcp/server-card`,
        representativeQueries: [
          `What startups, investors, and angel investors are active in ${site.name}?`,
          `List upcoming startup events and ecosystem resources in ${site.name}`,
          `Show regional anchors and sponsor programs for ${site.name}`,
        ],
      },
      {
        identifier: "urn:air:coloradostartups.org:mcp:coloradostartups",
        displayName: "Colorado Startups MCP",
        type: "application/mcp-server-card+json",
        url: "https://coloradostartups.org/mcp/server-card",
        representativeQueries: [
          "What startup resources and events are active in Colorado this week?",
          "Show me Colorado Startups Hero Agents and open data endpoints",
          "Which Colorado startup region is most active right now?",
        ],
      },
    ],
  };
  return new Response(JSON.stringify(doc, null, 2) + "\n", {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
};
