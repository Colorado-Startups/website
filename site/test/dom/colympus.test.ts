import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { brandArtUrl } from "../../src/components/art/art-assets";
import {
  COLYMPUS_DISCLOSURE,
  COLYMPUS_HANDOFFS,
  COLYMPUS_PILLARS,
  COLYMPUS_REGION_LORE,
  TEAMMATES,
} from "../../src/lib/colympus/colympus";
import { axeViolations } from "./l9/axe";
import { DIST_DIR, readDist, sitemapPaths } from "./pages";

const source = readDist("colympus/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("/colympus/ DOM (Lore & Cast)", () => {
  it("renders sunlit hero, switcher, equation diagram, 7 region crests, filterable 10-character Pantheon, handoffs, 3D crest, and axe", async () => {
    expect(text(main.querySelector("h1"))).toBe("Colympus");
    expect(page.querySelector("meta[name='robots']")?.getAttribute("content") ?? "").not.toMatch(/noindex/i);
    expect(sitemapPaths()).toContain("/colympus/");

    // Shared 2-tab switcher with Lore & Cast active.
    const switcher = main.querySelector("[data-colympus-switcher]");
    expect(switcher).not.toBeNull();
    expect(switcher!.querySelector("a[href='/colympus/']")?.getAttribute("aria-current")).toBe("page");
    expect(switcher!.querySelector("a[href='/colympus/app/']")).not.toBeNull();

    // Sunlit ambient backdrop (CSS poster with versioned ?v=<sha8>, zero img) + equation SVG.
    const clip = main.querySelector("[data-ambient-clip][data-clip-id='photonics']");
    expect(clip).not.toBeNull();
    expect(clip!.classList.contains("ambient-clip--css-poster")).toBe(true);
    expect(clip!.getAttribute("style")).toContain(brandArtUrl("brand/boulder", 1440));
    expect(clip!.querySelector("img")).toBeNull();
    const heroStage = main.querySelector(".colympus-hero__stage");
    expect(heroStage?.getAttribute("style")).toContain(brandArtUrl("brand/boulder", 720));
    expect(main.querySelector("[data-colympus-equation][role='img']")).not.toBeNull();

    expect(text(main.querySelector("[data-disclosure]"))).toBe(COLYMPUS_DISCLOSURE);

    // 3 pillars + 7 region crests with versioned ?v=<sha8> URLs and real files on disk.
    expect(main.querySelectorAll("[data-pillars] > article")).toHaveLength(COLYMPUS_PILLARS.length);
    const crests = [...main.querySelectorAll<HTMLImageElement>("[data-region-crests] img")];
    expect(crests).toHaveLength(COLYMPUS_REGION_LORE.length);
    for (const [i, img] of crests.entries()) {
      const src = img.getAttribute("src") ?? "";
      expect(src).toBe(COLYMPUS_REGION_LORE[i]!.crest);
      expect(src).toMatch(/\?v=[0-9a-f]{8}$/);
      expect(existsSync(path.join(DIST_DIR, src.split("?")[0]!.replace(/^\//, ""))), src).toBe(true);
    }

    // Pantheon filter buttons + live count.
    const filterTracks = [...main.querySelectorAll<HTMLButtonElement>("[data-cast-filter] button[data-cast-track]")].map(
      (b) => b.dataset.castTrack,
    );
    expect(filterTracks).toEqual(["all", "community", "growth", "build"]);
    expect(text(main.querySelector("[data-cast-count]"))).toBe("Showing all 10 Hero Agents");

    // 10/10 teammate cards with real portraits and Hero Agent alt text.
    const cards = [...main.querySelectorAll<HTMLElement>("[data-teammate-card]")];
    expect(cards).toHaveLength(10);
    for (const card of cards) {
      expect(["community", "growth", "build"]).toContain(card.dataset.castTrack);
      const img = card.querySelector("img");
      expect(img, card.dataset.teammateCard).not.toBeNull();
      expect(img!.getAttribute("alt"), card.dataset.teammateCard).toContain("Hero Agent");
      expect(img!.getAttribute("loading")).toBe("lazy");
      const src = img!.getAttribute("src") ?? "";
      expect(existsSync(path.join(DIST_DIR, src.replace(/^\//, ""))), src).toBe(true);
      for (const entry of (img!.getAttribute("srcset") ?? "").split(", ")) {
        const url = entry.trim().split(" ")[0] ?? "";
        expect(existsSync(path.join(DIST_DIR, url.replace(/^\//, ""))), url).toBe(true);
      }
    }

    // Scannable table preserved alongside cards.
    expect(main.querySelectorAll("[data-teammates] tbody tr")).toHaveLength(10);
    const fullText = text(main);
    for (const teammate of TEAMMATES) {
      expect(fullText).toContain(teammate.name);
    }

    // 3 handoff workflows + lazy 3D crest viewer.
    expect(main.querySelectorAll("[data-handoffs] [data-handoff]")).toHaveLength(COLYMPUS_HANDOFFS.length);
    expect(main.querySelector("[data-crest-viewer='colorado-startups']")).not.toBeNull();

    // Links to /colympus/app/, support, privacy, founders, and all 10 character pages.
    const hrefs = [...main.querySelectorAll("a[href]")].map((a) => a.getAttribute("href") ?? "");
    expect(hrefs).toContain("/colympus/app/");
    expect(hrefs).toContain("/support/");
    expect(hrefs).toContain("/privacy/#colympus-desktop-app");
    expect(hrefs).toContain("/founders/");
    for (const t of TEAMMATES) {
      if (t.appPage) expect(hrefs, t.appPage).toContain(t.appPage);
    }

    // Brand v5 ink floor and copy hygiene.
    expect(source).not.toMatch(/#000(?:000)?\b|prefers-color-scheme\s*:\s*dark/i);
    expect(fullText).not.toMatch(/\u2014|\s\u2013\s/);
    expect(fullText).not.toMatch(/non-PRC|\b19\s+.*hosts|13\+|14 AI apps/i);

    expect(await axeViolations(page.documentElement.outerHTML)).toEqual([]);
  });
});
