// Serves the pinned Brand favicon.ico for the active region site at /favicon.ico.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { APIRoute } from "astro";

import { loadSite } from "../site.ts";

export const GET: APIRoute = () => {
  const root = join(process.cwd(), "..");
  const site = loadSite(root, process.env.CS_SITE_ID ?? "genome-basin");
  const bytes = readFileSync(join(root, "site/public/art/brand/favicons", `${site.id}.ico`));
  return new Response(bytes, {
    headers: {
      "Content-Type": "image/x-icon",
    },
  });
};
