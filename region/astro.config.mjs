// @ts-check
// The region app: one build per region site. CS_SITE_ID names the site in
// sites/<id>/site.json (default genome-basin, the Phase 1 pilot). Static, no
// adapter, the same as site/astro.config.mjs.
import { readFileSync } from "node:fs";

import sitemap from "@astrojs/sitemap";
import { defineConfig } from "astro/config";

const id = process.env.CS_SITE_ID ?? "genome-basin";
const site = JSON.parse(readFileSync(new URL(`../sites/${id}/site.json`, import.meta.url), "utf8"));
if (!site.region) throw new Error(`sites/${id}/site.json has no region; the region app builds region sites only`);

// Every hoisted <script> stays an external /_astro/*.js file, as on the main
// site: region/public/_headers sets script-src 'self' with no 'unsafe-inline'.
const assetsInlineLimit = (/** @type {string} */ filePath) => (filePath.endsWith(".js") ? false : undefined);

export default defineConfig({
  site: `https://${site.domain}`,
  output: "static",
  trailingSlash: "always",
  build: { inlineStylesheets: "always" },
  vite: { build: { assetsInlineLimit } },
  integrations: [sitemap()],
});
