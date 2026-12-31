// L9 over the built site (run `npm run build` first; test:content does):
// /team/ and /get-involved/ render from data/team/*.yaml, /team/ shows the
// 10 Hero Agents ordered by startup usefulness (with no Site keepers section),
// and every open seat has a working "Email us about this seat" email, or an
// "Apply for this seat" link for a seat that takes applications (L19).
import { readFileSync } from "node:fs";
import path from "node:path";

import { comparePositions, PersonSchema, PositionSchema } from "@cs/shared";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { REGIONS } from "../../../src/lib/regions/match";
import { readDist, SITE_DIR } from "../pages";
import { ON_FIXTURES } from "../../people-source";
import { axeViolations } from "./axe";

const TEAM_DATA = path.resolve(SITE_DIR, "..", "data", "team");
const read = (file: string) => parse(readFileSync(path.join(TEAM_DATA, file), "utf8")) as unknown[];
const people = read("people.yaml").map((p) => PersonSchema.parse(p));
const positions = read("positions.yaml").map((p) => PositionSchema.parse(p));

const doc = (html: string) => new DOMParser().parseFromString(html, "text/html");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

function headingLevelsStep(page: Document): void {
  const levels = [...page.querySelectorAll("main :is(h1, h2, h3, h4, h5, h6)")].map((h) => Number(h.tagName[1]));
  expect(levels[0]).toBe(1);
  for (let i = 1; i < levels.length; i += 1) expect(levels[i]! - levels[i - 1]!).toBeLessThanOrEqual(1);
}

function idsUnique(page: Document): void {
  const ids = [...page.querySelectorAll("[id]")].map((e) => e.id);
  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
}

describe("/team/", () => {
  const source = readDist("team/index.html");
  const page = doc(source);
  const main = page.querySelector("main")!;

  it("shows leadership, keepers, team scenes, community team, optional volunteers, with thanks, and optional previous community managers in order", () => {
    const order = [...main.querySelectorAll(":scope > section[id]")].map((s) => s.id);
    const hasVolunteers = people.some((p) => p.group === "volunteers");
    const hasPreviousManagers = people.some((p) => p.group === "previous-community-managers");
    expect(order).toEqual([
      "leadership",
      "keepers",
      "team-scenes",
      "community-team",
      ...(hasVolunteers ? ["volunteers"] : []),
      "with-thanks",
      ...(hasPreviousManagers ? ["previous-community-managers"] : []),
    ]);
  });

  // The tests that name real people skip on fixtures (the public repo).
  it.skipIf(ON_FIXTURES)("puts Paul, Founder & President, under leadership", () => {
    const card = page.querySelector("#leadership [data-person='paul-foley']");
    expect(text(card?.querySelector("h3"))).toBe("Paul Foley");
    expect(text(card)).toContain("Founder & President");
    expect(text(card)).not.toMatch(/invest/i);
  });

  it("names #keepers as Hero Agents, omits the Site keepers section, and orders Hero Agents by startup usefulness", () => {
    expect(text(page.querySelector("#keepers-title"))).toBe("Hero Agents");
    expect(page.querySelector("#keepers .site-keepers")).toBeNull();
    expect(page.querySelectorAll("#keepers [data-keeper]")).toHaveLength(0);
    const teammates = [...page.querySelectorAll<HTMLElement>("#colympus-team [data-colympus-teammate]")];
    expect(teammates.map((c) => c.dataset.colympusTeammate)).toEqual([
      "webseidon",
      "perkules",
      "knowstor",
      "linken",
      "assistwen",
      "legallas",
      "gameia",
      "guildalf",
      "calendriel",
      "leaderbeard",
    ]);
  });

  it("shows the people in filled seats, and links to the open positions", () => {
    const filled = positions.filter((p) => p.status === "filled").map((p) => p.holder);
    const shown = [...page.querySelectorAll<HTMLElement>("#community-team [data-person]")].map((c) => c.dataset.person);
    expect(shown.sort()).toEqual([...filled].sort());
    if (positions.some((p) => p.status === "open")) {
      expect(page.querySelector("#community-team a[href='/get-involved/']")).not.toBeNull();
    }
  });

  it("shows volunteers from people.yaml in file order, and hides #volunteers when empty", () => {
    const expected = people.filter((p) => p.group === "volunteers").map((p) => p.id);
    const section = page.querySelector("#volunteers");
    if (expected.length === 0) {
      expect(section).toBeNull();
    } else {
      expect(section).not.toBeNull();
      const ids = [...section!.querySelectorAll<HTMLElement>("[data-person]")].map((c) => c.dataset.person);
      expect(ids).toEqual(expected);
    }
  });

  it("labels #with-thanks as Previous Community Directors", () => {
    expect(text(page.querySelector("#with-thanks-title"))).toBe("Previous Community Directors");
  });

  it("renders previous community managers as compact alumni cards in file order, or hides the section when empty", () => {
    const expected = people.filter((p) => p.group === "previous-community-managers");
    const section = page.querySelector("#previous-community-managers");
    if (expected.length === 0) {
      expect(section).toBeNull();
    } else {
      expect(section).not.toBeNull();
      const cards = [...section!.querySelectorAll<HTMLElement>("[data-person]")];
      expect(cards.map((c) => c.dataset.person)).toEqual(expected.map((p) => p.id));
      for (const person of expected) {
        const card = section!.querySelector(`[data-person='${person.id}']`);
        expect(card?.getAttribute("data-compact"), person.id).toBe("true");
        expect(text(card?.querySelector("h3")), person.id).toBe(person.name);
        expect(text(card), person.id).toContain(person.title);
        if (person.tenure) expect(text(card), person.id).toContain(person.tenure);
        if (person.photo) expect(card?.querySelector("img")?.getAttribute("alt"), person.id).toBe(`Photo of ${person.name}`);
        for (const link of person.links) {
          const anchor = card?.querySelector(`a[href='${link.href}']`);
          expect(anchor, `${person.id} ${link.href}`).not.toBeNull();
          expect(text(anchor?.querySelector(".visually-hidden")), person.id).toBe(`: ${person.name}`);
        }
      }
    }
  });

  it.skipIf(ON_FIXTURES)("thanks Micah and Lindsey with photos, distinct personal bios, and LinkedIn links", () => {
    const order = [...page.querySelectorAll<HTMLElement>("#with-thanks [data-person]")].map((c) => c.dataset.person);
    expect(order).toEqual(people.filter((p) => p.group === "with-thanks").map((p) => p.id));
    const bios: Record<string, string> = {};
    for (const id of ["micah-mador", "lindsey-rohde"]) {
      const card = page.querySelector(`#with-thanks [data-person='${id}']`);
      const person = people.find((p) => p.id === id)!;
      expect(card, id).not.toBeNull();
      expect(card?.querySelector("img")?.getAttribute("alt")).toBe(`Photo of ${person.name}`);
      const li = person.links.find((l) => l.label === "LinkedIn");
      expect(li, `${id} LinkedIn link`).toBeDefined();
      const u = new URL(li!.href);
      expect(u.hostname).toMatch(/(^|\.)linkedin\.com$/);
      expect(u.pathname.startsWith("/in/")).toBe(true);
      expect(card?.querySelector(`a[href='${li!.href}']`)).not.toBeNull();
      expect(person.bio.length, id).toBeGreaterThan(20);
      const bio = text(card?.querySelector(".person__text p:not(.person__title):not(.meta)"));
      expect(bio.length, id).toBeGreaterThan(20);
      expect(text(card), id).toContain(person.bio);
      bios[id] = bio;
    }
    expect(bios["micah-mador"]).not.toBe(bios["lindsey-rohde"]);
  });

  it("spotlights the Startup Community Project card inside #with-thanks", () => {
    const scp = page.querySelector("#with-thanks #startup-community-project");
    expect(scp).not.toBeNull();
    expect(text(scp?.querySelector("h3"))).toBe("Startup Community Project");
    expect(scp?.querySelector("img[alt='Startup Community Project logo']")).not.toBeNull();
    const badges = [...(scp?.querySelectorAll(".hall-badge") ?? [])].map((b) => text(b));
    expect(badges).toEqual(["Startup Ski Days", "Startup Hikes", "Welcome to Boulder", "Welcome to Denver"]);
    const cta = scp?.querySelector("a.btn.btn--gold[href='https://luma.com/startup-community-project']");
    expect(cta).not.toBeNull();
  });

  it("orders headings without skipping a level, and keeps ids unique", () => {
    headingLevelsStep(page);
    idsUnique(page);
  });

  // GO-LIVE C3: one Colorado Startups. The home page declares the Organization;
  // this page points at it by @id and adds Paul, whose @id the home page's
  // founder carries.
  describe.skipIf(ON_FIXTURES)("JSON-LD", () => {
    const ORG_ID = "https://coloradostartups.org/#organization";
    const ld = JSON.parse(page.querySelector("script[type='application/ld+json']")?.textContent ?? "{}");
    const graph = (ld["@graph"] ?? []) as Record<string, any>[];
    const about = graph.find((n) => n["@type"] === "AboutPage");
    const paul = graph.find((n) => n["@type"] === "Person");

    it("is an AboutPage about the home page's Organization, by @id", () => {
      expect(about?.mainEntity["@id"]).toBe(ORG_ID);
      expect(about?.isPartOf).toEqual({ "@id": "https://coloradostartups.org/#website" });
    });

    it("declares no second set of Organization facts", () => {
      expect(Object.keys(about?.mainEntity ?? {}).sort()).toEqual(["@id", "@type", "name", "url"]);
      expect(graph.filter((n) => n["@type"] === "Organization")).toEqual([]);
    });

    it("describes Paul once, with the @id the home page's founder uses", () => {
      expect(paul?.name).toBe("Paul Foley");
      expect(paul?.jobTitle).toBe("Founder & President");
      expect(paul?.["@id"]).toBe("https://coloradostartups.org/team/#paul-foley");
      expect(paul?.worksFor).toEqual({ "@id": ORG_ID });
      const home = doc(readDist("index.html"));
      const homeLd = JSON.parse(home.querySelector("script[type='application/ld+json']")?.textContent ?? "{}");
      const org = (homeLd["@graph"] ?? []).find((n: Record<string, any>) => n["@type"] === "Organization");
      expect(org?.founder["@id"]).toBe(paul?.["@id"]);
    });

    it("gives Paul an @id whose fragment lands on his card", () => {
      expect(page.getElementById(new URL(paul?.["@id"]).hash.slice(1))).not.toBeNull();
    });
  });

  it("passes axe (structure and ARIA)", async () => {
    expect(await axeViolations(source)).toEqual([]);
  });
});

describe("/get-involved/", () => {
  const source = readDist("get-involved/index.html");
  const page = doc(source);
  const main = page.querySelector("main")!;
  const cards = [...page.querySelectorAll<HTMLElement>("[data-position]")];

  it("renders every position once, grouped community, regions, cities, projects, in comparePositions() order", () => {
    const sorted = [...positions].sort(comparePositions(REGIONS));
    expect(cards.map((c) => c.dataset.position)).toEqual(sorted.map((p) => p.id));
    const groups = [...page.querySelectorAll<HTMLElement>("[data-position-group]")];
    expect(groups.map((g) => g.id)).toEqual(["community", "regions", "cities", "projects"]);
    for (const group of groups) {
      for (const card of group.querySelectorAll<HTMLElement>("[data-position]")) {
        expect(card.dataset.area).toBe(group.dataset.positionGroup);
      }
    }
  });

  for (const position of positions) {
    it(`shows title, summary, what you do and status for ${position.id}`, () => {
      const card = page.querySelector(`[data-position='${position.id}']`);
      expect(text(card?.querySelector("h3"))).toBe(position.title);
      expect(text(card)).toContain(position.summary);
      for (const line of position.what_you_do) expect(text(card)).toContain(line);
      expect(card?.getAttribute("data-status")).toBe(position.status);
      expect(text(card)).toContain(position.status === "open" ? "Open seat" : "Filled");
    });
  }

  const applying = (p: (typeof positions)[number]) => p.status === "open" && p.apply?.open === true;

  it("renders zero seat mailto buttons because every open seat takes online applications", () => {
    expect(positions.filter((p) => p.status === "open" && !applying(p))).toEqual([]);
    expect(page.querySelectorAll("[data-position] a[data-raise-hand]")).toHaveLength(0);
  });

  it("links a seat that takes applications to the form with the seat preselected, and offers no email", () => {
    const seats = positions.filter(applying);
    expect(seats.length).toBeGreaterThan(0);
    for (const position of seats) {
      const card = page.querySelector(`[data-position='${position.id}']`)!;
      const link = card.querySelector<HTMLAnchorElement>("a[data-apply]");
      expect(link?.getAttribute("href")).toBe(`/get-involved/apply/?role=${position.id}`);
      expect(text(link)).toBe(`Apply for this seat (${position.title})`);
      expect(card.querySelector("a[data-raise-hand]")).toBeNull();
    }
  });

  it("leads the first screen with one gold button to the seat list, and keeps the group jumps quiet (#229)", () => {
    const hero = main.querySelector("section[aria-labelledby='involved-title']")!;
    const gold = [...hero.querySelectorAll<HTMLAnchorElement>("a.btn--gold")];
    expect(gold.map((a) => text(a))).toEqual(["See open seats"]);
    const target = page.getElementById((gold[0]?.getAttribute("href") ?? "").replace(/^#/, ""));
    expect(target?.contains(cards[0]!)).toBe(true);
    const jumps = [...hero.querySelectorAll<HTMLAnchorElement>("nav[aria-label='Position groups'] a")];
    expect(jumps.map((a) => a.getAttribute("href"))).toEqual(["#community", "#regions", "#cities", "#projects"]);
    for (const a of jumps) expect([...a.classList]).toEqual(["btn", "btn--quiet"]);
  });

  it("ranks a seat's buttons: gold to apply on every open seat (#229)", () => {
    const apply = [...main.querySelectorAll("[data-position] a[data-apply]")];
    const email = [...main.querySelectorAll("[data-position] a[data-raise-hand]")];
    expect(apply).toHaveLength(positions.filter((p) => p.status === "open").length);
    expect(email).toHaveLength(0);
    for (const a of apply) expect([...a.classList]).toEqual(["btn", "btn--gold"]);
  });

  it("links a filled seat to its holder on the Team page", () => {
    for (const position of positions.filter((p) => p.status === "filled")) {
      const card = page.querySelector(`[data-position='${position.id}']`);
      expect(card?.querySelector(`a[href='/team/#${position.holder}']`)).not.toBeNull();
    }
  });

  it("uses no paid or hiring wording, and says volunteer only on seats that take applications (decisions 44 and 67)", () => {
    expect(text(main)).not.toMatch(/\b(paid|pay|salary|stipend|hiring|hire|job|jobs)\b/i);
    const rest = main.cloneNode(true) as HTMLElement;
    for (const card of rest.querySelectorAll<HTMLElement>("[data-position]")) {
      const seat = positions.find((p) => p.id === card.dataset.position);
      if (seat && applying(seat)) card.remove();
    }
    expect(text(rest)).not.toMatch(/\bvolunteer\w*\b/i);
  });

  it("orders headings without skipping a level, and keeps ids unique", () => {
    headingLevelsStep(page);
    idsUnique(page);
  });

  it("passes axe (structure and ARIA)", async () => {
    expect(await axeViolations(source)).toEqual([]);
  });
});
