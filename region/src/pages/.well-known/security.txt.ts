import type { APIRoute } from "astro";
import { join } from "node:path";
import { loadSite } from "../../site.ts";

export const GET: APIRoute = () => {
  const site = loadSite(join(process.cwd(), ".."), process.env.CS_SITE_ID ?? "genome-basin");
  const body = [
    `Contact: https://github.com/Colorado-Startups/${site.id}/security/advisories/new`,
    "Expires: 2027-12-09T00:00:00Z",
    "Preferred-Languages: en",
    `Canonical: https://${site.domain}/.well-known/security.txt`,
    `Policy: https://github.com/Colorado-Startups/${site.id}/blob/main/SECURITY.md`,
    "",
  ].join("\n");
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
