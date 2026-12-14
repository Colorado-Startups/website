// The header's nav items and its current-page test (cards #140, #141 and #150).
// The first block runs on nav.ts alone; the second reads the built site, so run
// `npm run build` first (test:content does).
import { describe, expect, it } from "vitest";

import { isCurrent, NAV, type NavItem } from "../../../src/components/ui/nav";
import { GUIDE_SLUGS } from "../../../src/lib/guides/guides";
import { contentPages, readDist } from "../pages";

const LABELS = [
  "Startups",
  "Investors",
  "Sponsors",
  "Mentors",
  "Resources",
  "Events",
  "Map",
  "Community",
  "Search",
  "Connect your AI",
];
const RESOURCES = NAV.find((item) => item.label === "Resources")!;

describe("NAV", () => {
  it("lists the ten contract items in order, Connect your AI last", () => {
    expect(NAV.map((item) => item.label)).toEqual(LABELS);
    expect(NAV.at(-1)?.href).toBe("/connect/");
  });

  it('calls the resources hub "Resources" and keeps its URL + ecosystem-canvas/guides/perks aliases', () => {
    expect(RESOURCES.href).toBe("/resources/");
    expect(RESOURCES.also).toContain("/ecosystem-canvas/");
    expect(RESOURCES.also).toContain("/perks/");
  });
});

describe("isCurrent", () => {
  const team: NavItem = { href: "/team/", label: "Team" };

  it("marks an item current on its own pages (known clean)", () => {
    expect(isCurrent(team, "/team/")).toBe(true);
    expect(isCurrent(RESOURCES, "/ecosystem-canvas/")).toBe(true);
    expect(isCurrent(RESOURCES, "/perks/")).toBe(true);
  });

  it("marks Resources current under /guides/", () => {
    expect(isCurrent(RESOURCES, "/guides/")).toBe(true);
    expect(isCurrent(RESOURCES, "/guides/funding-programs/")).toBe(true);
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
const current = (doc: Document) =>
  navLinks(doc)
    .filter((a) => a.getAttribute("aria-current") === "page")
    .map((a) => (a.textContent ?? "").trim());

describe("the built header", () => {
  it.each(contentPages().map((p) => [p.route, p] as const))("%s lists the ten items in order", (_route, page) => {
    const links = navLinks(parse(page.html));
    expect(links.map((a) => (a.textContent ?? "").trim())).toEqual(LABELS);
    expect(links.map((a) => a.getAttribute("href"))).toEqual(NAV.map((item) => item.href));
  });

  const cases: [string, string[]][] = [
    ["index.html", []],
    ["leaderboard/index.html", ["Startups"]],
    ["startups/index.html", ["Startups"]],
    ["investors/index.html", ["Investors"]],
    ["sponsors/index.html", ["Sponsors"]],
    ["ecosystem-canvas/index.html", ["Resources"]],
    ["perks/index.html", ["Resources"]],
    ["guides/index.html", ["Resources"]],
    ...GUIDE_SLUGS.map((slug): [string, string[]] => [`guides/${slug}/index.html`, ["Resources"]]),
    ["event-calendar/index.html", ["Events"]],
    ["map/index.html", ["Map"]],
    ["get-involved/index.html", ["Community"]],
    ["team/index.html", ["Community"]],
    ["community/index.html", ["Community"]],
    ["regions/index.html", ["Community"]],
    ["founders/index.html", ["Community"]],
    ["search/index.html", ["Search"]],
    ["ask/index.html", ["Search"]],
    ["connect/index.html", ["Connect your AI"]],
  ];
  it.each(cases)("%s marks %j as the current page", (file, expected) => {
    expect(current(parse(readDist(file)))).toEqual(expected);
  });
});
