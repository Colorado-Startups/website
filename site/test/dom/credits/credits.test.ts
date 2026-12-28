// Dedicated startup perks (/perks/) and startup credits (/startup-credits/)
// routes. Verifies notices, split catalogs, calculator anchor integrity,
// JSON-LD OfferCatalogs, sitemap membership, cross-links, and axe checks.
import { readFileSync } from "node:fs";
import path from "node:path";

import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { CREDITS_GUIDE, PYLON_CREDITS_URL, PYLON_REPO_URL } from "../../../src/lib/guides/credits";
import { partitionPerks, PERKS_PATH } from "../../../src/lib/perks/perk-views";
import { readDist, SITE_DIR, sitemapPaths } from "../pages";

const allPerks = JSON.parse(readFileSync(path.resolve(SITE_DIR, "..", "data", "perks", "open-perks.json"), "utf8")) as {
  id: string;
  program: string;
  provider: string;
  category: string;
  link: string;
  source: string;
  checked: string;
}[];
const { perks: perkItems, programs: creditItems } = partitionPerks(allPerks);
const doc = (file: string) => new DOMParser().parseFromString(readDist(file), "text/html");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

const perksPage = doc("perks/index.html");
const perksMain = perksPage.querySelector("main")!;
const perkCards = [...perksMain.querySelectorAll<HTMLElement>(".perk-card[id^='p-']")];

const creditsPage = doc("startup-credits/index.html");
const creditsMain = creditsPage.querySelector("main")!;
const creditCards = [...creditsMain.querySelectorAll<HTMLElement>(".perk-card[id^='p-']")];

describe(PERKS_PATH, () => {
  it("has its title, one h1 and a heading outline without skips", () => {
    expect(perksPage.title).toBe("Startup perks | Colorado Startups");
    expect(perksPage.querySelectorAll("h1")).toHaveLength(1);
    const levels = [...perksMain.querySelectorAll("h1, h2, h3, h4")].map((h) => Number(h.tagName[1]));
    levels.forEach((level, i) => {
      if (i > 0) expect(level - levels[i - 1], `h${level} after h${levels[i - 1]}`).toBeLessThanOrEqual(1);
    });
  });

  it("shows the notice near the top: terms change, no affiliation, no advice", () => {
    const notice = perksMain.querySelector("[data-credits-notice]");
    expect(notice?.closest("section")?.querySelector("h1")).not.toBeNull();
    expect(text(notice)).toMatch(/terms change/i);
    expect(text(notice)).toMatch(/not affiliated/);
    expect(text(notice)).toMatch(/legal, tax or financial advice/);
  });

  it("renders the 12 Startup Perks with Apply and source links, $550K+ caps, and no calculator or view pills", () => {
    expect(perkCards).toHaveLength(perkItems.length);
    expect(perkCards).toHaveLength(12);
    expect(text(perksMain)).toContain("$550K+");
    expect(perksMain.querySelector("[data-credits-calc]")).toBeNull();
    expect(perksMain.querySelector("[data-view-filter]")).toBeNull();
    expect(perksMain.querySelectorAll("[data-category-filter]")).toHaveLength(4);
    expect(perksMain.querySelectorAll("[data-bucket-filter]")).toHaveLength(3);
    for (const p of perkItems) {
      const card = perksMain.querySelector(`#p-${p.id}`);
      expect(card, p.id).not.toBeNull();
      expect(card?.querySelector(`a[href='/api/quests/go/explore_perks?target=${p.id}']`), p.id).not.toBeNull();
      expect(card?.querySelector(`a[href='${p.source}']`), p.id).not.toBeNull();
    }
    expect(perksMain.querySelector('a[href="/startup-credits/"]')).not.toBeNull();
    const embeddedCreditIds = JSON.parse(perksMain.querySelector<HTMLElement>("#perks-catalog")?.dataset.creditIds ?? "[]") as string[];
    expect(embeddedCreditIds).toEqual(creditItems.map((p) => p.id));
  });

  it("publishes canonical catalog URLs in built /data/perks.json", () => {
    const dataPerks = JSON.parse(readDist("data/perks.json")) as { id: string; category: string; url: string }[];
    expect(dataPerks).toHaveLength(allPerks.length);
    for (const p of perkItems) {
      expect(dataPerks.find((r) => r.id === p.id)?.url, p.id).toBe(`/perks/#p-${p.id}`);
    }
    for (const p of creditItems) {
      expect(dataPerks.find((r) => r.id === p.id)?.url, p.id).toBe(`/startup-credits/#p-${p.id}`);
    }
  });

  it("publishes /startup-credits/ in built /data/guides.json for startup-credits and how-to-get-involved", () => {
    const dataGuides = JSON.parse(readDist("data/guides.json")) as { id: string; url: string; answer: string }[];
    expect(dataGuides.find((g) => g.id === "startup-credits")?.url).toBe("/startup-credits/");
    const communityAnswer = dataGuides.find((g) => g.id === "how-to-get-involved")?.answer ?? "";
    expect(communityAnswer).toContain("https://coloradostartups.org/startup-credits/");
    expect(communityAnswer).not.toContain("explore verified startup credits at https://coloradostartups.org/perks/");
  });

  it("carries one JSON-LD OfferCatalog matching the 12 Startup Perks", () => {
    const blocks = perksPage.querySelectorAll("script[type='application/ld+json']");
    expect(blocks).toHaveLength(1);
    const ld = JSON.parse(blocks[0]!.textContent ?? "");
    expect(ld["@type"]).toBe("OfferCatalog");
    expect(ld.numberOfItems).toBe(12);
  });

  it("is in the sitemap and linked from Startup Resources", () => {
    expect(sitemapPaths()).toContain("/perks/");
    const closing = doc("ecosystem-canvas/index.html").querySelector("section[aria-labelledby='missing-title']");
    expect(closing?.querySelector("a[href='/perks/']")).not.toBeNull();
  });

  it("passes axe structure and ARIA checks", { timeout: 30_000 }, async () => {
    document.documentElement.innerHTML = perksPage.documentElement.innerHTML;
    for (const { name, value } of perksPage.documentElement.attributes) document.documentElement.setAttribute(name, value);
    const results = await axe.run(document, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});

describe(CREDITS_GUIDE.path, () => {
  it("has its title, one h1 and a heading outline without skips", () => {
    expect(creditsPage.title).toBe("Startup credits | Colorado Startups");
    expect(creditsPage.querySelectorAll("h1")).toHaveLength(1);
    const levels = [...creditsMain.querySelectorAll("h1, h2, h3, h4")].map((h) => Number(h.tagName[1]));
    levels.forEach((level, i) => {
      if (i > 0) expect(level - levels[i - 1], `h${level} after h${levels[i - 1]}`).toBeLessThanOrEqual(1);
    });
  });

  it("shows the notice near the top: terms change, no affiliation, no advice", () => {
    const notice = creditsMain.querySelector("[data-credits-notice]");
    expect(notice?.closest("section")?.querySelector("h1")).not.toBeNull();
    expect(text(notice)).toMatch(/terms change/i);
    expect(text(notice)).toMatch(/not affiliated/);
    expect(text(notice)).toMatch(/legal, tax or financial advice/);
  });

  it("renders the 35 Credit Programs with Apply and source links, $1.8M+ caps, and category filters", () => {
    expect(creditCards).toHaveLength(creditItems.length);
    expect(creditCards).toHaveLength(35);
    expect(text(creditsMain)).toContain("$1.8M+");
    expect(creditsMain.querySelector("[data-view-filter]")).toBeNull();
    expect(creditsMain.querySelectorAll("[data-category-filter]")).toHaveLength(3);
    expect(creditsMain.querySelectorAll("[data-bucket-filter]")).toHaveLength(3);
    for (const p of creditItems) {
      const card = creditsMain.querySelector(`#p-${p.id}`);
      expect(card, p.id).not.toBeNull();
      expect(card?.querySelector(`a[href='/api/quests/go/explore_credit_programs?target=${p.id}']`), p.id).not.toBeNull();
      expect(card?.querySelector(`a[href='${p.source}']`), p.id).not.toBeNull();
    }
    expect(creditsMain.querySelector('a[href="/perks/"]')).not.toBeNull();
  });

  it("renders the credits calculator with 29 programs whose anchors all exist on the page", () => {
    const calcItems = [...creditsMain.querySelectorAll<HTMLLIElement>("[data-calc-program]")];
    expect(calcItems).toHaveLength(29);
    for (const li of calcItems) {
      const id = li.dataset.calcProgram!;
      expect(creditsMain.querySelector(`#p-${id}`), id).not.toBeNull();
    }
  });

  it("carries one JSON-LD OfferCatalog matching the 35 Credit Programs", () => {
    const blocks = creditsPage.querySelectorAll("script[type='application/ld+json']");
    expect(blocks).toHaveLength(1);
    const ld = JSON.parse(blocks[0]!.textContent ?? "");
    expect(ld["@type"]).toBe("OfferCatalog");
    expect(ld.numberOfItems).toBe(35);
  });

  it("is in the sitemap and linked from the guides index and Startup Resources", () => {
    expect(sitemapPaths()).toContain("/startup-credits/");
    expect(doc("guides/index.html").querySelector("main [data-guide-item] a[href='/startup-credits/']")).not.toBeNull();
    const closing = doc("ecosystem-canvas/index.html").querySelector("section[aria-labelledby='missing-title']");
    expect(closing?.querySelector("a[href='/startup-credits/']")).not.toBeNull();
  });

  it("links out to Pylon for individual non-company offers via #individual-offers", () => {
    expect(creditsMain.querySelector('a[href="#individual-offers"]')).not.toBeNull();
    const callout = creditsMain.querySelector("[data-pylon-callout]#individual-offers");
    expect(callout).not.toBeNull();
    expect(callout?.querySelector(`a[href='${PYLON_CREDITS_URL}']`)).not.toBeNull();
    expect(callout?.querySelector(`a[href='${PYLON_REPO_URL}']`)).not.toBeNull();
  });

  it("passes axe structure and ARIA checks", { timeout: 30_000 }, async () => {
    document.documentElement.innerHTML = creditsPage.documentElement.innerHTML;
    for (const { name, value } of creditsPage.documentElement.attributes) document.documentElement.setAttribute(name, value);
    const results = await axe.run(document, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
