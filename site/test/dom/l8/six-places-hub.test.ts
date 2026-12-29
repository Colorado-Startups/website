import { REGION_IDS } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { readDist } from "../pages";

const doc = (file: string) => new DOMParser().parseFromString(readDist(file), "text/html");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("Wave 2 7-Place Hub, directories and open data", () => {
  it("/data/regions.json exposes all seven places, 8-way counts and activity ranks", () => {
    const data = JSON.parse(readDist("data/regions.json")) as Array<{
      id: string;
      counts: {
        startups: number;
        investors: number;
        angelInvestors?: number;
        sponsors: number;
        mentors: number;
        contributors: number;
        events: number;
        resources: number;
      };
      activity: { score: number; rank: number; totalRegions: number };
      project?: {
        slug: string;
        name: string;
        repoUrl: string;
        boardUrl: string;
        discussionsUrl: string;
        viewerUrl?: string;
      };
    }>;
    expect(data.map((r) => r.id)).toEqual([...REGION_IDS]);
    const ranks = data.map((r) => r.activity.rank).sort((a, b) => a - b);
    expect(ranks).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const viewerRegions = new Set(["photon-mountain", "fluxon-ridge", "plasma-prairie"]);
    for (const r of data) {
      expect(r.activity.totalRegions).toBe(7);
      const sum =
        r.counts.startups +
        r.counts.investors +
        (r.counts.angelInvestors ?? 0) +
        r.counts.sponsors +
        r.counts.mentors +
        r.counts.contributors +
        r.counts.events +
        r.counts.resources;
      expect(r.activity.score).toBe(sum);
      expect(r.project, r.id).toBeDefined();
      expect(r.project?.repoUrl).toMatch(/^https:\/\/github\.com\/Colorado-Startups\/[a-z0-9-]+$/);
      expect(r.project?.boardUrl).toMatch(/^https:\/\/github\.com\/orgs\/Colorado-Startups\/projects\/\d+$/);
      expect(r.project?.discussionsUrl).toBe(`${r.project?.repoUrl}/discussions`);
      if (viewerRegions.has(r.id)) {
        expect(r.project?.viewerUrl, r.id).toMatch(/^https:\/\/colorado-startups\.github\.io\/[a-z0-9-]+\/$/);
      } else {
        expect(r.project?.viewerUrl, r.id).toBeUndefined();
      }
    }
  });

  it("/regions/ renders the Activity Leaderboard with all seven places ranked #1 to #7", () => {
    const page = doc("regions/index.html");
    const rows = [...page.querySelectorAll<HTMLElement>(".board__table tbody tr[data-region]")];
    expect(rows).toHaveLength(7);
    expect(rows.map((r) => Number(r.dataset.rank))).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect([...page.querySelectorAll(".board__table thead th[scope='col']")].map((th) => text(th))).toEqual([
      "Rank",
      "Region",
      "Score",
      "Startups",
      "Investors",
      "Angels",
      "Sponsors",
      "Mentors",
      "Contributors",
      "Events",
      "Resources",
      "vs Silicon Valley",
      "Site & /mcp",
    ]);
    const md = readDist("regions/index.md");
    expect(md).toContain("## The Activity Leaderboard");
    for (const id of REGION_IDS) {
      expect(page.querySelector(`.board__table tr[data-region="${id}"]`)).not.toBeNull();
    }
  });

  it("every /regions/<id>/ page has its activity band, rank badge and markdown twin", () => {
    for (const id of REGION_IDS) {
      const page = doc(`regions/${id}/index.html`);
      const band = page.querySelector("[data-activity-band]");
      expect(band, id).not.toBeNull();
      expect(text(band?.querySelector(".activity-band__rank"))).toMatch(/^#[1-7] of 7$/);
      const md = readDist(`regions/${id}/index.md`);
      expect(md).toContain("Activity rank: #");
      expect(md).toContain("- Open-source moonshot project (");
      expect(md).toContain("- Moonshot project board: https://github.com/orgs/Colorado-Startups/projects/");
    }
  });

  it("/investors/ region KPI sums match verified firms plus deduped ecosystem investor listings", () => {
    const page = doc("investors/index.html");
    const cards = [...page.querySelectorAll<HTMLElement>('article[id^="investor-"].investor-card')];
    expect(cards).toHaveLength(107);
    const extraRows = [...page.querySelectorAll<HTMLElement>("#ecosystem-investors .ecosystem-investor-row")];
    expect(extraRows.length).toBeGreaterThan(0);
    const pioneerFund = cards.find((r) => text(r.querySelector("h3")) === "Pioneer Fund");
    expect(pioneerFund?.dataset.region).toBe("fluxon-ridge");
    expect(pioneerFund?.dataset.city).toBe("Colorado Springs");
    expect(extraRows.some((r) => text(r.querySelector("h3")) === "Pioneer Fund")).toBe(false);
    expect(page.querySelector('[data-investor-city] option[value="Colorado Springs"]')).not.toBeNull();
    expect(extraRows.some((r) => text(r.querySelector("h3")) === "Yellow Duck Capital")).toBe(false);
    expect(extraRows.some((r) => text(r.querySelector("h3")) === "Boulder Food Group Partners")).toBe(false);
    expect(extraRows.some((r) => text(r.querySelector("h3")) === "FirstMile Ventures")).toBe(false);
    expect(extraRows.some((r) => text(r.querySelector("h3")) === "Grotech")).toBe(false);
    const kpis = [...page.querySelectorAll<HTMLElement>("[data-region-kpi]")];
    const kpiSum = kpis.reduce((sum, li) => sum + Number(text(li.querySelector(".region-kpis__n"))), 0);
    expect(kpiSum).toBe(cards.length + extraRows.length);
    for (const kpi of kpis) {
      const regionId = kpi.dataset.regionKpi!;
      const expectedCount =
        cards.filter((c) => c.dataset.region === regionId).length +
        extraRows.filter((r) => r.dataset.region === regionId).length;
      expect(Number(text(kpi.querySelector(".region-kpis__n"))), regionId).toBe(expectedCount);
    }
    expect(Number(text(page.querySelector('[data-region-kpi="plasma-prairie"] .region-kpis__n')))).toBeGreaterThanOrEqual(2);
    expect(Number(text(page.querySelector('[data-region-kpi="photon-mountain"] .region-kpis__n')))).toBeGreaterThanOrEqual(46);
    const md = readDist("investors/index.md");
    expect(md).toContain("# Colorado Investors");
    expect(md).toContain("Ecosystem investor listings");
  });

  it("Activity Leaderboard mobile labels and /ecosystem-canvas/ drill-down parity hooks are present", () => {
    const regionsPage = doc("regions/index.html");
    const tdWithLabel = regionsPage.querySelectorAll(".board__table tbody td[data-label]");
    expect(tdWithLabel.length).toBeGreaterThan(0);
    const resourceLink = regionsPage.querySelector<HTMLAnchorElement>(
      '.board__table a[href*="/ecosystem-canvas/?region="]',
    );
    expect(resourceLink?.getAttribute("href")).toContain("&exclude=investor");

    const canvasPage = doc("ecosystem-canvas/index.html");
    expect(canvasPage.querySelector("[data-resource][data-region]")).not.toBeNull();
    expect(canvasPage.querySelector("[data-canvas-region]")).not.toBeNull();
    expect(canvasPage.querySelector("[data-canvas-exclude]")).not.toBeNull();
  });

  it("/startups/ renders Leaderboard startups with matching region KPIs and ItemList JSON-LD", () => {
    const page = doc("startups/index.html");
    const rows = [...page.querySelectorAll<HTMLElement>("#startup-table tbody tr")];
    expect(rows.length).toBeGreaterThan(0);
    const kpis = [...page.querySelectorAll<HTMLElement>("[data-region-kpi]")];
    const kpiSum = kpis.reduce((sum, li) => sum + Number(text(li.querySelector(".kpis__n"))), 0);
    expect(kpiSum).toBe(rows.length);
    for (const kpi of kpis) {
      const regionId = kpi.dataset.regionKpi!;
      expect(Number(text(kpi.querySelector(".kpis__n"))), regionId).toBe(rows.filter((r) => r.dataset.region === regionId).length);
    }
    const jsonLd = JSON.parse(page.querySelector('script[type="application/ld+json"]')?.textContent ?? "{}");
    expect(jsonLd["@type"]).toBe("ItemList");
    const md = readDist("startups/index.md");
    expect(md).toContain("# Colorado startups");
  });
});
