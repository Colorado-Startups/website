// DOM checks for the three community, contribution, and volunteer leadership
// guides under /guides/, plus their indexing in /data/guides.json, /llms.txt,
// /llms-full.txt, and the sitemap.
import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { COMMUNITY_GUIDES } from "../../src/lib/guides/community-guides";
import { ACTIVE_PUBLIC_REPO_COUNT, ALL_PUBLIC_REPOS } from "../../src/lib/open-source/repos";
import { keeperNames, undisclosedKeeperSentences } from "../unit/l29/keeper-disclosure";
import { readDist, sitemapPaths } from "./pages";

const doc = (file: string) => new DOMParser().parseFromString(readDist(file), "text/html");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe.each(COMMUNITY_GUIDES)("/guides/$slug/", (g) => {
  const file = `guides/${g.slug}/index.html`;
  const page = doc(file);
  const main = page.querySelector("main")!;

  it("has one h1, non-skipping headings, unique ids, and is in the sitemap", () => {
    expect(page.querySelectorAll("h1")).toHaveLength(1);
    expect(text(page.querySelector("h1"))).toBe(g.title);
    const levels = [...main.querySelectorAll("h1, h2, h3, h4")].map((h) => Number(h.tagName[1]));
    for (let i = 1; i < levels.length; i += 1) {
      expect(levels[i]! - levels[i - 1]!, `h${levels[i]} after h${levels[i - 1]}`).toBeLessThanOrEqual(1);
    }
    const ids = [...page.querySelectorAll("[id]")].map((e) => e.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    expect(sitemapPaths()).toContain(g.path);
  });

  it("has no em dashes or spaced en dashes and discloses keepers", () => {
    const content = text(main);
    expect(content).not.toMatch(/—|\s–\s/);
    expect(undisclosedKeeperSentences(content, keeperNames())).toEqual([]);
  });

  it("passes axe (structure and ARIA)", { timeout: 30_000 }, async () => {
    document.documentElement.innerHTML = page.documentElement.innerHTML;
    for (const { name, value } of page.documentElement.attributes) document.documentElement.setAttribute(name, value);
    const results = await axe.run(document, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});

describe("community guides coverage & machine indexing", () => {
  it("lists all 50 active public repos on /guides/how-to-help-build/", () => {
    const mainText = text(doc("guides/how-to-help-build/index.html").querySelector("main"));
    expect(ACTIVE_PUBLIC_REPO_COUNT).toBe(50);
    for (const repo of ALL_PUBLIC_REPOS) {
      expect(mainText, repo.name).toContain(repo.name);
    }
    expect(mainText).toContain("data/contributor-leaderboard/regions.yaml");
  });

  it("indexes all 3 community guides in /data/guides.json, /llms.txt, and /llms-full.txt", () => {
    const guidesJson = JSON.parse(readDist("data/guides.json")) as { id: string; url: string; answer: string }[];
    const llms = readDist("llms.txt");
    const llmsFull = readDist("llms-full.txt");
    for (const g of COMMUNITY_GUIDES) {
      const entry = guidesJson.find((item) => item.id === g.slug);
      expect(entry, g.slug).toBeDefined();
      expect(entry?.url).toBe(g.path);
      expect(entry?.answer.length).toBeGreaterThan(200);
      expect(entry?.answer.length).toBeLessThanOrEqual(8000);
      expect(llms).toContain(`https://coloradostartups.org${g.path}`);
      expect(llmsFull).toContain(`https://coloradostartups.org${g.path}`);
    }
  });

  it("shows accurate dynamic seat counts on /get-involved/apply/ description", () => {
    const desc = doc("get-involved/apply/index.html").querySelector('meta[name="description"]')?.getAttribute("content") ?? "";
    expect(desc).toContain("3 Community Captains, 7 Regional Connectors, 17 City Hosts, and 6 Public Repo Maintainers");
  });
});
