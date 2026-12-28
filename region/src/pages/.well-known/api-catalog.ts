import type { APIRoute } from "astro";
import { join } from "node:path";
import { loadSite } from "../../site.ts";

const DATA_FILES = [
  "companies",
  "investors",
  "angel-investors",
  "sponsor-leaderboard",
  "mentor-leaderboard",
  "resources",
  "events",
  "regions",
  "anchors",
] as const;

export const GET: APIRoute = () => {
  const site = loadSite(join(process.cwd(), ".."), process.env.CS_SITE_ID ?? "neuron-basin");
  const base = `https://${site.domain}`;
  const catalog = {
    linkset: [
      {
        anchor: `${base}/`,
        "service-desc": [
          { href: `${base}/llms.txt`, type: "text/plain" },
          { href: `${base}/.well-known/ard.json`, type: "application/json" },
          { href: `${base}/.well-known/ai-catalog.json`, type: "application/ai-catalog+json" },
          { href: `${base}/mcp/server-card`, type: "application/mcp-server-card+json" },
        ],
        service: [{ href: `${base}/mcp` }],
        item: DATA_FILES.map((file) => ({ href: `${base}/data/${file}.json`, type: "application/json" })),
      },
    ],
  };
  return new Response(JSON.stringify(catalog, null, 2) + "\n", {
    headers: {
      "Content-Type": 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"',
    },
  });
};
