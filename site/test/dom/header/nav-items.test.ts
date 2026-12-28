// The header's nav items, grouped dropdowns, and current-page test.
// The first block runs on nav.ts alone; the second reads the built site, so run
// `npm run build` first (test:content does).
import { describe, expect, it } from "vitest";

import { isCurrent, isEntryCurrent, isNavGroup, NAV, NAV_ITEMS, type NavItem } from "../../../src/components/ui/nav";
import { GUIDE_SLUGS } from "../../../src/lib/guides/guides";
import { contentPages, readDist } from "../pages";

const TOP_LABELS = ["Regions", "Leaderboards", "Resources", "Events", "Community"];
const CONTRACT_PAIRS: [string, string][] = [
  ["Startups", "/startups/"],
  ["Investors", "/investors/"],
  ["Sponsors", "/sponsors/"],
  ["Mentors", "/mentors/"],
  ["Resources", "/resources/"],
  ["Events", "/events/"],
  ["Map", "/map/"],
  ["Community", "/community/"],
  ["Search", "/search/"],
  ["Connect your AI", "/connect/"],
];
const ALL_NAV_LINKS = NAV_ITEMS.flatMap((entry) => (isNavGroup(entry) ? entry.items : [entry]));
const RESOURCES = NAV.find((item) => item.label === "Resources")!;

describe("NAV", () => {
  it("exposes five clean top-level navigation items", () => {
    expect(NAV_ITEMS.map((item) => item.label)).toEqual(TOP_LABELS);
  });

  it("keeps the flat NAV compatibility list in contract order with Connect your AI last", () => {
    expect(NAV.map((item) => [item.label, item.href])).toEqual(CONTRACT_PAIRS);
    expect(NAV.at(-1)?.label).toBe("Connect your AI");
  });

  it("retains every contract link and key ecosystem destination inside NAV_ITEMS", () => {
    const pairs = ALL_NAV_LINKS.map((item) => [item.label, item.href]);
    for (const pair of CONTRACT_PAIRS) {
      const [label, href] = pair;
      if (href === "/investors/") {
        expect(pairs).toContainEqual(["Investment Firms", "/investors/"]);
        continue;
      }
      expect(pairs).toContainEqual([label, href]);
    }
    for (const extra of [
      ["All Leaderboards", "/leaderboards/"],
      ["Angel Investors", "/angel-investors/"],
      ["Economic Dev & SBDC", "/economic-development/"],
      ["Regions", "/regions/"],
      ["Contributors", "/contributors/"],
      ["Founders Guild", "/founders/"],
      ["Contribute", "/contribute/"],
      ["Hero Agents", "/agents/"],
    ]) {
      expect(pairs).toContainEqual(extra);
    }
    expect(NAV_ITEMS.map((item) => item.label)).not.toContain("Colympus");
  });

  it('calls the resources hub "Resources" and keeps its URL + ecosystem-canvas/guides/perks/startup-credits aliases', () => {
    expect(RESOURCES.href).toBe("/resources/");
    expect(RESOURCES.also).toContain("/ecosystem-canvas/");
    expect(RESOURCES.also).toContain("/perks/");
    expect(RESOURCES.also).toContain("/startup-credits/");
  });
});

describe("isCurrent", () => {
  const team: NavItem = { href: "/team/", label: "Team" };

  it("marks an item current on its own pages (known clean)", () => {
    expect(isCurrent(team, "/team/")).toBe(true);
    expect(isCurrent(RESOURCES, "/ecosystem-canvas/")).toBe(true);
    expect(isCurrent(RESOURCES, "/perks/")).toBe(true);
    expect(isCurrent(RESOURCES, "/startup-credits/")).toBe(true);
  });

  it("marks Resources current under /guides/", () => {
    expect(isCurrent(RESOURCES, "/guides/")).toBe(true);
    expect(isCurrent(RESOURCES, "/guides/funding-programs/")).toBe(true);
  });

  it("marks grouped entries current when a child route matches", () => {
    const leaderboards = NAV_ITEMS.find((e) => e.label === "Leaderboards")!;
    expect(isEntryCurrent(leaderboards, "/leaderboards/")).toBe(true);
    expect(isEntryCurrent(leaderboards, "/contributors/")).toBe(true);
    expect(isEntryCurrent(leaderboards, "/sponsor-leaderboard/")).toBe(true);
    expect(isEntryCurrent(leaderboards, "/events/")).toBe(false);
  });

  it("leaves an item alone on other pages (known bad)", () => {
    expect(isCurrent(team, "/")).toBe(false);
    expect(isCurrent(team, "/teams/")).toBe(false);
    expect(isCurrent(RESOURCES, "/guidesx/")).toBe(false);
    expect(isCurrent(RESOURCES, "/leaderboard/")).toBe(false);
  });
});

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");
const navLinks = (doc: Document) => [...doc.querySelectorAll<HTMLAnchorElement>("header #site-nav ul a")];
const topLabels = (doc: Document) =>
  [...doc.querySelectorAll<HTMLElement>("header #site-nav > ul > li > a, header #site-nav > ul > li > details > summary")].map((el) =>
    (el.textContent ?? "").trim(),
  );
const current = (doc: Document) =>
  navLinks(doc)
    .filter((a) => a.getAttribute("aria-current") === "page")
    .map((a) => (a.textContent ?? "").trim());

describe("the built header", () => {
  it.each(contentPages().map((p) => [p.route, p] as const))("%s renders the five top-level slots and every contract link", (_route, page) => {
    const doc = parse(page.html);
    expect(topLabels(doc)).toEqual(TOP_LABELS);
    const pairs = navLinks(doc).map((a) => [(a.textContent ?? "").trim(), a.getAttribute("href")]);
    for (const pair of CONTRACT_PAIRS) {
      const [label, href] = pair;
      if (href === "/investors/") {
        expect(pairs).toContainEqual(["Investment Firms", "/investors/"]);
        continue;
      }
      expect(pairs).toContainEqual([label, href]);
    }
    expect(doc.querySelector("header #site-nav .cta")?.getAttribute("href")).toBe("/community/");
  });

  const cases: [string, string[]][] = [
    ["index.html", []],
    ["leaderboards/index.html", ["All Leaderboards"]],
    ["leaderboard/index.html", ["Startups"]],
    ["startups/index.html", ["Startups"]],
    ["investors/index.html", ["Investment Firms"]],
    ["angel-investors/index.html", ["Angel Investors"]],
    ["economic-development/index.html", ["Economic Dev & SBDC"]],
    ["sponsors/index.html", ["Sponsors"]],
    ["contributors/index.html", ["Contributors"]],
    ["ecosystem-canvas/index.html", ["Resources"]],
    ["perks/index.html", ["Perks"]],
    ["startup-credits/index.html", ["Credits"]],
    ["guides/index.html", ["Guides"]],
    ...GUIDE_SLUGS.map((slug): [string, string[]] => [`guides/${slug}/index.html`, ["Guides"]]),
    ["event-calendar/index.html", ["Events"]],
    ["map/index.html", ["Map"]],
    ["get-involved/index.html", ["Get involved"]],
    ["team/index.html", ["Team"]],
    ["community/index.html", ["Community"]],
    ["regions/index.html", ["Regions"]],
    ["founders/index.html", ["Founders Guild"]],
    ["search/index.html", ["Search"]],
    ["ask/index.html", ["Search"]],
    ["connect/index.html", ["Connect your AI"]],
    ["contribute/index.html", ["Contribute"]],
    ["agents/index.html", ["Hero Agents"]],
  ];
  it.each(cases)("%s marks %j as the current page", (file, expected) => {
    expect(current(parse(readDist(file)))).toEqual(expected);
  });
});
