// DOM, accessibility, brand, and content-policy checks for /sponsor-leaderboard/
// and /sponsor-leaderboard/rate/ over the built site (run `npm run build` first).
import { readFileSync } from "node:fs";
import path from "node:path";

import { OpenSponsorSchema, SPONSOR_CRITERIA } from "@cs/shared";
import axe from "axe-core";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import * as z from "zod";

import { readDist, SITE_DIR, sitemapPaths } from "./pages";

const ROOT = path.resolve(SITE_DIR, "..");
const AI_RECOMMEND = parse(readFileSync(path.join(ROOT, "01_doctrine", "ai_recommend.yaml"), "utf8")) as {
  never_offer: string[];
};
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const NEVER_OFFER_RE = new RegExp(
  `\\b(?:${[...AI_RECOMMEND.never_offer].sort((a, b) => b.length - a.length).map((t) => escapeRegex(t).replace(/ /gu, "\\s+")).join("|")})\\b`,
  "giu",
);

const doc = (file: string) => new DOMParser().parseFromString(readDist(file), "text/html");
const mainText = (file: string) => (doc(file).querySelector("main")?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("/sponsor-leaderboard/", () => {
  const html = readDist("sponsor-leaderboard/index.html");
  const page = doc("sponsor-leaderboard/index.html");
  const main = page.querySelector("main")!;

  it("renders Core-register UI with zero keeper art beside sponsor listings", () => {
    expect(main.querySelectorAll("[data-portrait], [data-art], .hall-seal, img[src*='/art/brand/']")).toHaveLength(0);
    expect(page.querySelectorAll('article[id^="sponsor-"]')).toHaveLength(14);
  });

  it("lists all 14 sponsors alphabetically and unranked", () => {
    const names = [...page.querySelectorAll<HTMLElement>('article[id^="sponsor-"] h3 a')].map((a) =>
      (a.textContent ?? "").trim(),
    );
    expect(names).toHaveLength(14);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));
    expect(mainText("sponsor-leaderboard/index.html")).toContain("Unranked, alphabetical directory");
  });

  it("shows the Dual-Pillar summary, 7 Impact Karma criteria, Sponsorus link and disclosure", () => {
    const text = mainText("sponsor-leaderboard/index.html");
    expect(text).toContain("3-Year Verified Community Sponsor Dollars ($)");
    expect(text).toContain("Impact Karma");
    expect(text).toContain("Sponsorus is an AI agent run by Colorado Startups.");
    for (const criterion of SPONSOR_CRITERIA) {
      expect(text).toContain(criterion.label);
    }
    expect(page.querySelector('a[href="/connect/#sponsorus"]')).not.toBeNull();
    expect(page.querySelector('a[href="/sponsor-leaderboard/rate/"]')).not.toBeNull();
    expect(page.querySelector('a[href="/data/sponsor-leaderboard.json"]')).not.toBeNull();
  });

  it("keeps canonical URL, light-only mode (zero #000 or dark mode), and sitemap indexing", () => {
    expect(page.querySelector('meta[name="robots"][content*="noindex"]')).toBeNull();
    expect(page.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      "https://coloradostartups.org/sponsor-leaderboard/",
    );
    expect(page.querySelector('meta[name="color-scheme"]')?.getAttribute("content")).toBe("only light");
    expect(html).not.toMatch(/#000(?:000)?\b|prefers-color-scheme\s*:\s*dark/i);
    expect(sitemapPaths()).toContain("/sponsor-leaderboard/");
  });

  it("satisfies writing, Colorado, non-election, and AI allow-list rules", () => {
    for (const file of ["sponsor-leaderboard/index.html", "sponsor-leaderboard/rate/index.html"]) {
      const text = mainText(file);
      expect(text, file).not.toContain("\u2014");
      expect(text, file).not.toContain(" \u2013 ");
      expect(text, file).not.toMatch(/\bCO\b/);
      const forbiddenElection = ["vo" + "te", "vot" + "ing", "vot" + "er", "ball" + "ot", "elec" + "tion", "candi" + "date", "endor" + "se"];
      expect(text.toLowerCase(), file).not.toMatch(new RegExp(`\\b(?:${forbiddenElection.join("|")})\\b`));
      expect(text.toLowerCase(), file).not.toContain("investor");
      expect(text.match(NEVER_OFFER_RE), file).toBeNull();
    }
  });

  it("passes axe-core structure and ARIA checks", async () => {
    for (const file of ["sponsor-leaderboard/index.html", "sponsor-leaderboard/rate/index.html"]) {
      const parsed = doc(file).documentElement;
      document.documentElement.innerHTML = parsed.innerHTML;
      for (const { name, value } of parsed.attributes) document.documentElement.setAttribute(name, value);
      const results = await axe.run(document, { iframes: false, rules: { "color-contrast": { enabled: false } } });
      expect(results.violations.map((v) => `${v.id}: ${v.help}`), file).toEqual([]);
    }
  });

  it("emits valid OpenSponsor[] JSON at /data/sponsor-leaderboard.json", () => {
    const raw = JSON.parse(readDist("data/sponsor-leaderboard.json")) as unknown;
    const sponsors = z.array(OpenSponsorSchema).parse(raw);
    expect(sponsors).toHaveLength(14);
  });
});
