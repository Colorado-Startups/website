import type { APIRoute } from "astro";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { regionFaviconPath } from "../site.ts";

export const prerender = true;

export const GET: APIRoute = () => {
  const root = join(process.cwd(), "..");
  const id = process.env.CS_SITE_ID ?? "genome-basin";
  const ico = readFileSync(regionFaviconPath(root, id));
  return new Response(ico, {
    headers: { "Content-Type": "image/x-icon" },
  });
};
