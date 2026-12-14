import type { APIRoute } from "astro";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const GET: APIRoute = () => {
  const siteId = process.env.CS_SITE_ID ?? "genome-basin";
  const anchorsPath = join(process.cwd(), "..", "sites", siteId, "pack", "anchors.json");
  const raw = existsSync(anchorsPath)
    ? readFileSync(anchorsPath, "utf8")
    : JSON.stringify({ region: siteId, anchors: [] });
  return new Response(raw, {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
};
