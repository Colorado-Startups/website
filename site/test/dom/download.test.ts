// /download/ over the built site (website#181). The delivery Worker rewrites
// this page by its data-download-* hooks (worker/routes/download-page.ts), so
// the built page must carry every hook and every state the Worker can pick.
// Read straight from assets, it shows only the "missing" state. It stays out
// of search and the sitemap, and runs no script of its own.
import { describe, expect, it } from "vitest";

import { OSES } from "../../worker/delivery/catalog";
import { DOWNLOAD_HOOKS, DOWNLOAD_STATES } from "../../worker/routes/download-page";
import { axeViolations } from "./l9/axe";
import { readDist, sitemapPaths } from "./pages";

const source = readDist("download/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;

describe("/download/", () => {
  it("has one block per state the Worker can pick, and shows only 'missing'", () => {
    const blocks = [...main.querySelectorAll<HTMLElement>(`[${DOWNLOAD_HOOKS.state}]`)];
    expect(blocks.map((b) => b.getAttribute(DOWNLOAD_HOOKS.state)).sort()).toEqual([...DOWNLOAD_STATES].sort());
    expect(blocks.filter((b) => !b.hidden).map((b) => b.getAttribute(DOWNLOAD_HOOKS.state))).toEqual(["missing"]);
  });

  it("carries a product slot, an install link and one link per OS for the Worker to fill", () => {
    const ready = main.querySelector(`[${DOWNLOAD_HOOKS.state}="ready"]`)!;
    expect(ready.querySelector(`[${DOWNLOAD_HOOKS.product}]`)).not.toBeNull();
    expect(ready.querySelector(`a[${DOWNLOAD_HOOKS.install}]`)).not.toBeNull();
    const items = [...ready.querySelectorAll(`[${DOWNLOAD_HOOKS.os}]`)].map((li) => li.getAttribute(DOWNLOAD_HOOKS.os));
    expect(items).toEqual([...OSES]);
    for (const os of OSES) {
      const item = ready.querySelector(`[${DOWNLOAD_HOOKS.os}="${os}"]`)!;
      expect(item.querySelector(`a[${DOWNLOAD_HOOKS.link}="${os}"]`), os).not.toBeNull();
    }
  });

  it("stays out of search and the sitemap", () => {
    expect(page.querySelector("meta[name='robots']")?.getAttribute("content")).toBe("noindex, nofollow");
    expect(sitemapPaths()).not.toContain("/download/");
  });

  it("passes axe (structure and ARIA)", async () => {
    expect(await axeViolations(source)).toEqual([]);
  });
});
