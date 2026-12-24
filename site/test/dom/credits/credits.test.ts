// Canonical startup perks and credits route (/perks/, migrated from
// /guides/startup-credits/ with a 301 redirect in Wave 3). Verifies the
// notice, active open-perks catalog, JSON-LD OfferCatalog, house writing
// rules, sitemap membership, and cross-links from /guides/ and
// /ecosystem-canvas/.
import { readFileSync } from "node:fs";
import path from "node:path";

import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { CREDITS_GUIDE, PYLON_CREDITS_URL, PYLON_REPO_URL } from "../../../src/lib/guides/credits";
import { readDist, SITE_DIR, sitemapPaths } from "../pages";

const perks = JSON.parse(readFileSync(path.resolve(SITE_DIR, "..", "data", "perks", "open-perks.json"), "utf8")) as {
  id: string;
  program: string;
  provider: string;
  link: string;
  source: string;
  checked: string;
}[];
const doc = (file: string) => new DOMParser().parseFromString(readDist(file), "text/html");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

const page = doc("perks/index.html");
const main = page.querySelector("main")!;
const cards = [...main.querySelectorAll<HTMLElement>(".perk-card[id^='p-']")];

describe(CREDITS_GUIDE.path, () => {
  it("has its title, one h1 and a heading outline without skips", () => {
    expect(page.title).toBe("Startup perks | Colorado Startups");
    expect(page.querySelectorAll("h1")).toHaveLength(1);
    const levels = [...main.querySelectorAll("h1, h2, h3, h4")].map((h) => Number(h.tagName[1]));
    levels.forEach((level, i) => {
      if (i > 0) expect(level - levels[i - 1], `h${level} after h${levels[i - 1]}`).toBeLessThanOrEqual(1);
    });
  });

  it("shows the notice near the top: terms change, no affiliation, no advice", () => {
    const notice = main.querySelector("[data-credits-notice]");
    expect(notice?.closest("section")?.querySelector("h1")).not.toBeNull();
    expect(text(notice)).toMatch(/terms change/i);
    expect(text(notice)).toMatch(/not affiliated/);
    expect(text(notice)).toMatch(/legal, tax or financial advice/);
  });

  it("renders every verified perk with Apply and first-party source links", () => {
    expect(cards).toHaveLength(perks.length);
    for (const p of perks) {
      const card = main.querySelector(`#p-${p.id}`);
      expect(card, p.id).not.toBeNull();
      expect(card?.querySelector(`a[href='${p.link}']`), p.id).not.toBeNull();
      expect(card?.querySelector(`a[href='${p.source}']`), p.id).not.toBeNull();
    }
  });

  it("carries one JSON-LD OfferCatalog matching the active perks", () => {
    const blocks = page.querySelectorAll("script[type='application/ld+json']");
    expect(blocks).toHaveLength(1);
    const ld = JSON.parse(blocks[0]!.textContent ?? "");
    expect(ld["@type"]).toBe("OfferCatalog");
    expect(ld.numberOfItems).toBe(cards.length);
  });

  it("is in the sitemap and linked from the guides index and Startup Resources", () => {
    expect(sitemapPaths()).toContain("/perks/");
    expect(doc("guides/index.html").querySelector("main [data-guide-item] a[href='/perks/']")).not.toBeNull();
    const closing = doc("ecosystem-canvas/index.html").querySelector("section[aria-labelledby='missing-title']");
    expect(closing?.querySelector("a[href='/perks/']")).not.toBeNull();
  });

  it("links out to Pylon for individual non-company offers via #individual-offers", () => {
    expect(main.querySelector('a[href="#individual-offers"]')).not.toBeNull();
    const callout = main.querySelector("[data-pylon-callout]#individual-offers");
    expect(callout).not.toBeNull();
    expect(callout?.querySelector(`a[href='${PYLON_CREDITS_URL}']`)).not.toBeNull();
    expect(callout?.querySelector(`a[href='${PYLON_REPO_URL}']`)).not.toBeNull();
  });

  it("renders view filter pills and tags every perk card as perks or programs", () => {
    expect(main.querySelector('[data-view-filter="all"]')).not.toBeNull();
    expect(main.querySelector('[data-view-filter="perks"]')).not.toBeNull();
    expect(main.querySelector('[data-view-filter="programs"]')).not.toBeNull();
    const perksCards = cards.filter((c) => c.dataset.view === "perks");
    const programCards = cards.filter((c) => c.dataset.view === "programs");
    expect(perksCards).toHaveLength(12);
    expect(programCards).toHaveLength(35);
    expect(perksCards.length + programCards.length).toBe(cards.length);
  });

  it("passes axe structure and ARIA checks", { timeout: 30_000 }, async () => {
    document.documentElement.innerHTML = page.documentElement.innerHTML;
    for (const { name, value } of page.documentElement.attributes) document.documentElement.setAttribute(name, value);
    const results = await axe.run(document, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
