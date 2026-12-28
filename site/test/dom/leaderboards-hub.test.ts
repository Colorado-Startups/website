// DOM, accessibility, Decision 17 isolation, and live Karma sort-control checks
// for /leaderboards/ and all dual-pillar boards over the built site.
import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { readDist, sitemapPaths } from "./pages";

const doc = (file: string) => new DOMParser().parseFromString(readDist(file), "text/html");
const mainText = (file: string) => (doc(file).querySelector("main")?.textContent ?? "").replace(/\s+/g, " ").trim();

const BOARD_LINKS = [
  "/startups/",
  "/investors/",
  "/angel-investors/",
  "/sponsors/",
  "/mentors/",
  "/economic-development/",
  "/contributors/",
] as const;

describe("/leaderboards/ unified hub", () => {
  const html = readDist("leaderboards/index.html");
  const page = doc("leaderboards/index.html");
  const main = page.querySelector("main")!;

  it("compares all 7 dual-pillar boards with links, actions, and Core-register UI (zero keeper art)", () => {
    expect(main.querySelectorAll("[data-portrait], [data-art], .hall-seal, img[src*='/art/brand/']")).toHaveLength(0);
    expect(page.querySelectorAll("tr[data-board]")).toHaveLength(7);
    expect(page.querySelectorAll("article[data-board-card]")).toHaveLength(7);
    for (const href of BOARD_LINKS) {
      expect(main.querySelector(`a[href="${href}"]`), href).not.toBeNull();
    }
    const text = mainText("leaderboards/index.html");
    expect(text).toContain("Investors");
    expect(text).toContain("Angels");
    expect(text).toContain("Agencies");
    expect(text).toContain("World Impact Karma");
    expect(text).toContain("April");
    expect(text).toContain("|additions| + |deletions|");
    expect(text).toContain("Score = Startups + Investors + Angels + Sponsors + Mentors + Contributors + Upcoming Events + Non-Investor Resources");
  });

  it("keeps canonical URL, light-only mode, sitemap indexing, and JSON-LD CollectionPage", () => {
    expect(page.querySelector('meta[name="robots"][content*="noindex"]')).toBeNull();
    expect(page.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      "https://coloradostartups.org/leaderboards/",
    );
    expect(page.querySelector('meta[name="color-scheme"]')?.getAttribute("content")).toBe("only light");
    expect(html).not.toMatch(/#000(?:000)?\b|prefers-color-scheme\s*:\s*dark/i);
    expect(sitemapPaths()).toContain("/leaderboards/");
    const jsonLd = JSON.parse(page.querySelector('script[type="application/ld+json"]')?.textContent ?? "{}");
    expect(jsonLd["@type"]).toBe("CollectionPage");
    expect(jsonLd.mainEntity?.numberOfItems).toBe(7);
  });

  it("has zero em dashes, spaced en dashes, or forbidden election words", () => {
    const text = mainText("leaderboards/index.html");
    expect(text).not.toContain("\u2014");
    expect(text).not.toContain(" \u2013 ");
    expect(text).not.toMatch(/\bCO\b/);
    const forbiddenElection = ["vo" + "te", "vot" + "ing", "vot" + "er", "ball" + "ot", "elec" + "tion", "candi" + "date", "endor" + "se"];
    expect(text.toLowerCase()).not.toMatch(new RegExp(`\\b(?:${forbiddenElection.join("|")})\\b`));
  });

  it("passes axe-core structure and ARIA checks", async () => {
    const parsed = page.documentElement;
    document.documentElement.innerHTML = parsed.innerHTML;
    for (const { name, value } of parsed.attributes) document.documentElement.setAttribute(name, value);
    const results = await axe.run(document, { iframes: false, rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});

describe("live Karma sort controls and Decision 17 isolation", () => {
  it.each([
    "startups/index.html",
    "investors/index.html",
    "angel-investors/index.html",
    "sponsors/index.html",
    "mentors/index.html",
  ])("%s renders progressive-enhancement Karma sort controls (N >= 5)", (file) => {
    const page = doc(file);
    const controls = page.querySelector("[data-karma-sort-controls]");
    expect(controls, file).not.toBeNull();
    expect(controls?.querySelector('button[data-sort-mode="alpha"]'), file).not.toBeNull();
    const karmaBtn = controls?.querySelector<HTMLButtonElement>('button[data-sort-mode="karma"]');
    expect(karmaBtn, file).not.toBeNull();
    expect(karmaBtn?.disabled, file).toBe(true);
    expect(mainText(file)).toContain("April");
  });

  it.each([
    "startups/index.html",
    "sponsors/index.html",
    "sponsor-leaderboard/index.html",
  ])("preserves Decision 17 isolation on %s (no 'investor' inside <main>)", (file) => {
    expect(mainText(file).toLowerCase(), file).not.toContain("investor");
  });
});
