import type { APIRoute } from "astro";
import { join } from "node:path";
import { loadSite } from "../../site.ts";

export const GET: APIRoute = () => {
  const site = loadSite(join(process.cwd(), ".."), process.env.CS_SITE_ID ?? "neuron-basin");
  const base = `https://${site.domain}`;
  const doc = {
    specVersion: "0.9",
    entries: [
      {
        identifier: `urn:air:${site.domain}:mcp:${site.region}`,
        type: "application/mcp-server-card+json",
        url: `${base}/mcp/server-card`,
      },
      {
        identifier: "urn:air:coloradostartups.org:mcp:coloradostartups",
        type: "application/mcp-server-card+json",
        url: "https://coloradostartups.org/mcp/server-card",
      },
    ],
  };
  return new Response(JSON.stringify(doc, null, 2) + "\n", {
    headers: { "Content-Type": "application/ai-catalog+json; charset=utf-8" },
  });
};
