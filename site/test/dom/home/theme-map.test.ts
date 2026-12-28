import { REGION_BRAND_STEM } from "../../../src/components/art/keepers";
import { REGION_IDS } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { CALENDAR_TIMEZONE } from "../../../src/components/info/links";
import { cssRules, pageCss } from "../page-polish/css";
import { readDist } from "../pages";

const parse = (file: string) => new DOMParser().parseFromString(readDist(file), "text/html");
const home = parse("index.html");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("home maps", () => {
  it("draws the full-width statewide map over its relief, with a focusable link on each zone", () => {
    const map = home.querySelector("figure#home-map")!;
    const relief = map.querySelector("img.colorado-map__relief")!;
    expect(relief.getAttribute("loading"), "the first screen's image").toBe("eager");
    expect(relief.getAttribute("fetchpriority")).toBe("high");
    expect(map.querySelector(".colorado-map__drawing svg[role='img']")).not.toBeNull();
    expect(map.hasAttribute("data-colorado-map"), "lazy 3D live map armed on the home page").toBe(true);
    expect(map.querySelector("[data-map-open]"), "click-to-open 3D trigger").not.toBeNull();
    const hits = [...map.querySelectorAll<HTMLAnchorElement>("a.colorado-map__hit")];
    expect(hits.map((a) => a.getAttribute("href")).sort()).toEqual(REGION_IDS.map((id) => `/regions/${id}/`).sort());
    for (const a of hits) {
      expect(a.hasAttribute("tabindex"), "in the tab order").toBe(false);
      expect(a.hasAttribute("aria-hidden"), "in the accessibility tree").toBe(false);
      expect(a.getAttribute("aria-label")).toMatch(/ on the map$/);
    }
  });
});

const COUNTS = ["companies", "investors", "angelInvestors", "sponsors", "mentors", "contributors", "events", "resources"] as const;
const nums = (root: Element, sel: (key: string) => string) => COUNTS.map((k) => text(root.querySelector(sel(k))));
const table = home.querySelector<HTMLTableElement>("table[data-zone-counts]")!;
const cardOf = (id: string) => home.querySelector(`#home-map .colorado-map__card[data-zone='${id}']`)!;

describe("Region Games scoreboard on home", () => {
  it("labels the map as Regions and the standings table as Region Games", () => {
    const regionsHeading = home.querySelector("h2#where")!;
    const map = home.querySelector("figure#home-map")!;
    const gamesHeading = home.querySelector(".where__list h2#region-games")!;

    expect(text(regionsHeading)).toBe("Regions");
    expect(regionsHeading.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    expect(text(gamesHeading)).toBe("Region Games");
    expect(map.compareDocumentPosition(gamesHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(gamesHeading.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps MapLibre out of static home scripts (loaded lazily on demand)", () => {
    expect(home.querySelector("[data-colorado-map]")).not.toBeNull();
    expect(home.querySelector("[data-map-canvas]")).not.toBeNull();
    const scripts = [...home.querySelectorAll("script[src]")].map((s) => s.getAttribute("src")!);
    expect(scripts.some((s) => /maplibre/i.test(s))).toBe(false);
    for (const s of home.querySelectorAll("script:not([src])")) expect(s.textContent ?? "").not.toMatch(/maplibre/i);
  });

  it.each(REGION_IDS)("gives the %s zone a focus card with crest, name, and 8 counts", (id) => {
    const card = cardOf(id);
    expect(card, id).not.toBeNull();
    expect(card.previousElementSibling?.matches(`a.colorado-map__hit[data-zone='${id}']`), "the card follows its zone").toBe(true);
    const crest = card.querySelector<HTMLImageElement>("img.colorado-map__crest")!;
    expect(crest.getAttribute("src")).toMatch(new RegExp(`^/art/brand/${REGION_BRAND_STEM[id]}-512-512\\.webp\\?v=[0-9a-f]{8}$`));
    expect(Number(crest.getAttribute("width"))).toBeGreaterThanOrEqual(32);
    expect(text(card.querySelector(".colorado-map__card-name")).length).toBeGreaterThan(0);
    for (const n of nums(card, (k) => `[data-count='${k}'] dd`)) expect(n).toMatch(/^\d+$/);
  });

  it("ranks all seven regions #1 to #7 matching /data/regions.json with joint Colorado Compute attribution", () => {
    const rows = [...table.querySelectorAll("tbody tr[data-zone-row]")];
    expect(rows.map((r) => Number(r.getAttribute("data-rank")))).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(rows.map((r) => r.getAttribute("data-zone-row")).sort()).toEqual([...REGION_IDS].sort());

    const api = JSON.parse(readDist("data/regions.json")) as Array<{
      id: string;
      counts: {
        startups: number;
        investors: number;
        angelInvestors: number;
        sponsors: number;
        mentors: number;
        contributors: number;
        events: number;
        resources: number;
      };
      activity: { score: number; rank: number };
    }>;
    const byId = new Map(api.map((r) => [r.id, r]));

    for (const row of rows) {
      const id = row.getAttribute("data-zone-row")!;
      const apiRow = byId.get(id)!;
      expect(row.querySelector(`a[href='/regions/${id}/'] img`), id).not.toBeNull();
      expect(Number(row.getAttribute("data-rank")), id).toBe(apiRow.activity.rank);
      expect(Number(text(row.querySelector("td[data-count='score']"))), id).toBe(apiRow.activity.score);
      expect(Number(text(row.querySelector("td[data-count='companies']"))), id).toBe(apiRow.counts.startups);
      expect(Number(text(row.querySelector("td[data-count='investors']"))), id).toBe(apiRow.counts.investors);
      expect(Number(text(row.querySelector("td[data-count='angel-investors']"))), id).toBe(apiRow.counts.angelInvestors);
      expect(Number(text(row.querySelector("td[data-count='sponsors']"))), id).toBe(apiRow.counts.sponsors);
      expect(Number(text(row.querySelector("td[data-count='mentors']"))), id).toBe(apiRow.counts.mentors);
      expect(Number(text(row.querySelector("td[data-count='contributors']"))), id).toBe(apiRow.counts.contributors);
      expect(Number(text(row.querySelector("td[data-count='events']"))), id).toBe(apiRow.counts.events);
      expect(Number(text(row.querySelector("td[data-count='resources']"))), id).toBe(apiRow.counts.resources);
    }

    expect([...table.querySelectorAll("thead th[scope='col']")].map((th) => text(th))).toEqual([
      "Rank",
      "Region",
      "Score",
      "Startups",
      "Investment Firms",
      "Angel Investors",
      "Sponsors",
      "Mentors",
      "Contributors",
      "Events",
      "Resources",
      "Site",
    ]);
  });

  it("shows the Region Games formula, joint attribution line, and Denver build date", () => {
    const asOf = new Date(table.getAttribute("data-as-of")!);
    const note = home.querySelector(".zones__as-of")!;
    expect(note.closest("section")).toBe(table.closest("section"));
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: CALENDAR_TIMEZONE }).format(asOf);
    expect(note.querySelector("time")?.getAttribute("datetime")).toBe(day);
    expect(text(note)).toContain(
      "Score = Startups + Investment Firms + Angel Investors + Sponsors + Mentors + Contributors + Upcoming Events + Non-Investor Resources.",
    );
    expect(text(note)).toContain("Built jointly by Colorado Startups and Colorado Compute.");
    expect(text(note)).toMatch(/As of \w{3} \d{1,2}, \d{4}, Denver time\.$/);
  });

  it("opens a zone's card on keyboard focus only, never on hover or tap (WCAG 1.4.13)", () => {
    const rules = cssRules(pageCss(readDist("index.html")));
    const opens = rules.filter((r) => r.decls["visibility"] === "visible" && r.selectors.some((s) => s.endsWith(".colorado-map__card")));
    expect(opens.length, "a rule that shows the card").toBeGreaterThan(0);
    for (const r of opens) {
      for (const s of r.selectors) {
        expect(s, "opened by focus").toMatch(/:focus-visible \+ \.colorado-map__card$/);
        expect(s, "not by hover or tap").not.toMatch(/:hover|:active/);
      }
    }
    for (const r of rules.filter((r) => r.selectors.includes(".colorado-map__card"))) {
      expect(r.decls["pointer-events"], "the card takes the pointer").not.toBe("none");
    }
  });
});
