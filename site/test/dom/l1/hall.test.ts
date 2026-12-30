import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

import { REGION_IDS, WAYS_IN } from "@cs/shared";
import axe from "axe-core";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { STARTUP_COMMUNITY_PROJECT_URL } from "../../../src/components/hall/channels";
import { SLACK_JOIN } from "../../../src/lib/communitas/join";
import { builtPages, DIST_DIR, readDist, SITE_DIR } from "../pages";

// L1: the Hall front as it ships. Built HTML from dist/ (run `npm run build`
// first; test:content does). Color contrast needs a real browser, so it runs
// in e2e/l1.spec.ts; everything else is checked here.

const PAGES = {
  home: "index.html",
  community: "community/index.html",
  links: "links/index.html",
  founders: "founders/index.html",
} as const;
type PageKey = keyof typeof PAGES;

const doc = (key: PageKey) => new DOMParser().parseFromString(readDist(PAGES[key]), "text/html");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const yamlFile = <T>(rel: string) => parse(readFileSync(path.join(SITE_DIR, "..", rel), "utf8")) as T;

const DESCRIPTOR = "A community of founders building companies in Colorado.";

// Routes other lanes own and build (00_project_system/lanes/README.md).
// A link from these pages may point at one before that lane's PR merges.
const OTHER_LANE_ROUTES = new Set([
  "/regions/",
  ...REGION_IDS.map((id) => `/regions/${id}/`),
  "/team/",
  "/get-involved/",
  "/dispatches/",
  "/newsletter/",
  "/event-calendar/",
  "/resources/",
  "/events/",
  "/code-of-conduct/",
  "/contact/",
  "/privacy/",
]);
// Every outside host these pages may link to.
const EXTERNAL_HOSTS = new Set([
  "www.linkedin.com",
  "docs.google.com",
  "luma.com",
  "github.com",
  "guild.coloradostartups.org",
  "photonmountain.co",
  "fluxon-ridge.coloradostartups.org",
  "plasma-prairie.coloradostartups.org",
  "graviton-upland.coloradostartups.org",
  "thermamesa.co",
  "neuron-basin.coloradostartups.org",
  "zeolite-plateau.coloradostartups.org",
]);
// Short links that the built _redirects sends off the site with a 302: the
// Slack sign-up (#128). redirects.test.ts checks where they land.
const OFF_SITE_SHORT_LINKS = new Set(
  readDist("_redirects")
    .split("\n")
    .filter((line) => line.endsWith(" 302"))
    .map((line) => line.split(" ")[0]),
);
// Worker-served allowlisted quest verification redirect routes.
const WORKER_QUEST_GO_ROUTES = new Set([
  "/api/quests/go/join_linkedin_group",
  "/api/quests/go/explore_events",
  "/api/quests/go/explore_regions",
  "/api/quests/go/explore_map",
  "/api/quests/go/explore_leaderboards",
  "/api/quests/go/explore_resources",
  "/api/quests/go/explore_perks",
  "/api/quests/go/explore_credit_programs",
]);

describe("home page", () => {
  const home = doc("home");
  const main = home.querySelector("main")!;

  it("renders a hero heading and lede; the descriptor opens the meta description", () => {
    expect(text(home.querySelector("h1")).length).toBeGreaterThan(0);
    expect(text(home.querySelector(".hero .lede")).length).toBeGreaterThan(0);
    expect(text(home.querySelector(".hero .lede"))).not.toContain(DESCRIPTOR);
    expect(home.querySelector('meta[name="description"]')?.getAttribute("content")?.startsWith(DESCRIPTOR)).toBe(true);
  });

  // Board #13 Card C2: Gameia's full-size 3D Join Colorado Startups
  // quest replaces the legacy Hero buttons/links.
  it("offers Gameia's Join Colorado Startups quest form in the hero", () => {
    expect(main.querySelector('.hero [data-character-npc="gameia"][data-npc-instance="home-hero"]')).not.toBeNull();
    const cta = main.querySelector(".hero [data-hero-quest-open]");
    expect(text(cta).length).toBeGreaterThan(0);
    const form = main.querySelector('.hero form[data-community-join-form][action="/api/community/join"]');
    expect(form).not.toBeNull();
  });

  it("draws the statewide map, with lazy 3D trigger and no static MapLibre script", () => {
    expect(main.querySelector("#home-map svg[role='img']")).not.toBeNull();
    expect(main.querySelector("[data-colorado-map]")).not.toBeNull();
    expect(main.querySelector("[data-map-open]")).not.toBeNull();
    const scripts = [...home.querySelectorAll("script[src]")].map((s) => s.getAttribute("src")!);
    expect(scripts.some((s) => /maplibre/i.test(s))).toBe(false);
  });

  it("links all seven regions ranked #1 to #7 in Region Games order, each linking to its page", () => {
    const regions = REGION_IDS.map((id) => yamlFile<{ id: string; name: string }>("data/regions/" + id + ".yaml"));
    const nameById = new Map(regions.map((r) => [r.id, r.name]));
    const chips = [...main.querySelectorAll(".region-link")];
    expect(chips).toHaveLength(7);
    expect(chips.map((c) => c.getAttribute("href")).sort()).toEqual([...REGION_IDS].map((id) => `/regions/${id}/`).sort());
    for (const chip of chips) {
      const id = chip.getAttribute("href")!.split("/").filter(Boolean).pop()!;
      expect(text(chip.querySelector(".region-link__name"))).toBe(nameById.get(id));
    }
  });

  it("counts the five Explore hub tiles matching Leaderbeard's karma hubs", () => {
    const tiles = [...main.querySelectorAll("ul.explore-grid .explore")];
    expect(tiles.map((t) => t.getAttribute("href"))).toEqual([
      "/startups/",
      "/investors/",
      "/sponsors/",
      "/mentors/",
      "/contributors/",
    ]);
    for (const tile of tiles) expect(Number(text(tile.querySelector(".explore__count")))).toBeGreaterThan(0);
  });

  it("never ties the Leaderboard to investing", () => {
    for (const a of main.querySelectorAll(`a[href="${WAYS_IN.leaderboard}"]`)) expect(text(a)).not.toMatch(/invest|fund|capital/i);
  });

  it("sends the Ask box to /ask/ and shows the /mcp address", () => {
    const form = main.querySelector("form[role='search']");
    expect(form?.getAttribute("action")).toBe("/ask/");
    expect(form?.querySelector("input[name='q']")).not.toBeNull();
    expect(text(main.querySelector("#mcp-quest code"))).toMatch(/\/mcp$/);
  });

  it("closes with the 2-box Explore row for Team and Hero Agents, with zero keeper strip or Rive canvases", () => {
    expect(main.querySelector("[data-keeper-strip]")).toBeNull();
    expect(main.querySelector("[data-rive-canvas]")).toBeNull();
    const row = main.querySelector("[data-explore-team-agents]")!;
    const team = row.querySelector('a[href="/team/"]')!;
    const agents = row.querySelector('a[href="/agents/"]')!;
    expect(team.querySelector(".explore__count")).toBeNull();
    expect(Number(text(agents.querySelector(".explore__count")))).toBeGreaterThan(0);
  });
});

describe("Organization and WebSite JSON-LD on the home page", () => {
  const home = doc("home");
  const blocks = [...home.querySelectorAll('script[type="application/ld+json"]')];
  const ld = JSON.parse(blocks[0]?.textContent ?? "{}") as Record<string, unknown>;
  const graph = (ld["@graph"] ?? []) as Record<string, unknown>[];
  const org = graph.find((n) => n["@type"] === "Organization") ?? {};
  const site = graph.find((n) => n["@type"] === "WebSite") ?? {};

  it("ships exactly one block, and it parses to a graph of the Organization and the WebSite", () => {
    expect(blocks).toHaveLength(1);
    expect(ld["@context"]).toBe("https://schema.org");
    expect(graph.map((n) => n["@type"])).toEqual(["Organization", "WebSite"]);
  });

  it("gives the WebSite the Organization as publisher, by @id", () => {
    expect(org["@id"]).toBe("https://coloradostartups.org/#organization");
    expect(site["@id"]).toBe("https://coloradostartups.org/#website");
    expect(site.url).toBe("https://coloradostartups.org/");
    expect(site.publisher).toEqual({ "@id": org["@id"] });
  });

  it("has a name, url, logo, address and sameAs of the right shape", () => {
    expect(org.name).toBe("Colorado Startups");
    expect(org.url).toBe("https://coloradostartups.org/");
    const logo = new URL(org.logo as string);
    expect(logo.origin).toBe("https://coloradostartups.org");
    expect(existsSync(path.join(DIST_DIR, logo.pathname)), "the logo file ships in dist/").toBe(true);
    const address = org.address as Record<string, string>;
    expect(address["@type"]).toBe("PostalAddress");
    for (const key of ["streetAddress", "addressLocality", "addressRegion", "postalCode", "addressCountry"]) {
      expect(address[key], key).toBeTruthy();
    }
    expect(org.sameAs).toEqual([WAYS_IN["linkedin-page"], WAYS_IN["linkedin-group"], "https://github.com/Colorado-Startups"]);
  });

  it("gives the same postal address the footer prints", () => {
    const address = org.address as Record<string, string>;
    const footer = text(home.querySelector(".site-footer"));
    expect(footer).toContain(address.streetAddress);
    expect(footer).toContain(`${address.addressLocality}, ${address.addressRegion} ${address.postalCode}`);
  });

  it("does not re-declare the full Organization or WebSite graph on other pages", () => {
    for (const key of ["community", "links", "founders"] as const) {
      const blocks = [...doc(key).querySelectorAll('script[type="application/ld+json"]')];
      for (const block of blocks) {
        const parsed = JSON.parse(block.textContent ?? "{}") as Record<string, unknown>;
        const nodes = Array.isArray(parsed["@graph"]) ? (parsed["@graph"] as Record<string, unknown>[]) : [parsed];
        for (const node of nodes) {
          expect(node["@type"], key).not.toBe("Organization");
          expect(node["@type"], key).not.toBe("WebSite");
        }
      }
    }
  });
});

describe("community page", () => {
  const community = doc("community");
  const main = community.querySelector("main")!;

  it("puts founders first, then the people who back them, in one line (decision 46)", () => {
    expect(text(main.querySelector(".lede"))).toMatch(/^For founders building companies in Colorado, and the people who back them\.$/);
  });

  it("shows the brand's crest banner, both sizes, with alt text", () => {
    const banner = main.querySelector<HTMLImageElement>(".hero__banner");
    expect(banner?.getAttribute("src")).toBe("/art/brand/banner-480x600.png");
    expect(banner?.getAttribute("srcset")).toContain("/art/brand/banner-960x1200.png 960w");
    expect(banner?.getAttribute("alt")).toMatch(/crest/);
    for (const file of ["banner-480x600.png", "banner-960x1200.png"]) {
      expect(existsSync(path.join(DIST_DIR, "art/brand", file)), file).toBe(true);
    }
  });

  it("offers the four ways in as channel tiles, each through WAYS_IN with one action", () => {
    const channels = [...main.querySelectorAll("[data-channel]")];
    expect(channels.map((c) => c.getAttribute("data-channel"))).toEqual(["slack", "linkedin-group", "linkedin-page", "newsletter"]);
    for (const c of channels) {
      const kind = c.getAttribute("data-channel") as keyof typeof WAYS_IN;
      expect(c.querySelector("h3")).not.toBeNull();
      expect(c.querySelector(".channel__icon svg")).not.toBeNull();
      expect([...c.querySelectorAll("a.btn")].map((a) => a.getAttribute("href"))).toEqual([WAYS_IN[kind]]);
    }
    // The Slack tile holds the page's one gold button.
    expect([...main.querySelectorAll("a.btn--gold")].map((a) => a.closest("[data-channel]")?.getAttribute("data-channel"))).toEqual([
      "slack",
    ]);
  });

  it("shows the Code of Conduct's three promotion rules as icons and links the Code", () => {
    const rules = [...main.querySelectorAll("[data-rules] li")];
    expect(rules.map((li) => text(li.querySelector("strong")))).toEqual(["Promote in One Place", "No Investment Offers", "No Cold Pitches"]);
    for (const li of rules) expect(li.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    expect(main.querySelector('a[href="/code-of-conduct/"]')).not.toBeNull();
    expect(main.querySelector('a[href="/get-involved/"]')).not.toBeNull();
  });

  it("places the full welcome desk, and leaves the newsletter form to /newsletter/", () => {
    expect(main.querySelector('.welcome-desk[data-compact="false"]')).not.toBeNull();
    expect(main.querySelector("form[data-newsletter]")).toBeNull();
    expect(main.querySelector('[data-channel="newsletter"] a.btn')?.getAttribute("href")).toBe("/newsletter/");
  });
});

describe("links page", () => {
  const links = doc("links");
  const main = links.querySelector("main")!;

  it("opens the Slack onboarding page at /join/slack/ with the shared Slack note", () => {
    const entry = main.querySelector("[data-slack-entry] a.btn");
    expect(entry?.getAttribute("href")).toBe(WAYS_IN.slack);
    expect(text(entry)).toBe("Join the Slack");
    expect(text(main.querySelector(`#${entry?.getAttribute("aria-describedby")}`))).toBe(SLACK_JOIN.note);
  });

  it("never links the retired Slack Google Form or LaunchPass on any built page", () => {
    for (const page of builtPages()) {
      expect(page.html, page.route).not.toContain("1FAIpQLSfM6EPCuXJ8IukLjApcecvggB7UoaXVGwLpqgNF5aPacRYNvQ");
      expect(page.html, page.route).not.toMatch(/launchpass\.com\/colorado-startups/);
    }
  });

  it("points Startup Hikes and Ski Days to the Startup Community Project", () => {
    expect(main.querySelector(`a[href="${STARTUP_COMMUNITY_PROJECT_URL}"]`)).not.toBeNull();
  });

  it("collects no data itself", () => {
    expect(main.querySelector("form, input, textarea, select")).toBeNull();
  });
});

describe("founders page", () => {
  const founders = doc("founders");
  const main = founders.querySelector("main")!;

  it("explains the private, founders-only Founders Guild and says acceptance is required", () => {
    expect(text(main)).toMatch(/The Founders Guild/i);
    expect(text(main)).toMatch(/for founders only/);
    expect(text(main)).toMatch(/Acceptance is required/i);
  });

  it("names no date", () => {
    expect(text(main)).not.toMatch(
      /\b20\d\d\b|\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/,
    );
  });

  // Step F1: the page's one form is the waitlist. Every field sits inside it.
  it("has one form, the waitlist, and no field outside it", () => {
    const forms = [...main.querySelectorAll("form")];
    expect(forms.map((f) => f.getAttribute("action"))).toEqual(["/api/waitlist"]);
    for (const field of main.querySelectorAll("input, textarea, select")) {
      expect(field.closest("form"), field.outerHTML.slice(0, 80)).toBe(forms[0]);
    }
  });

  it("shows Your founder level with Level 0 to Level 5 tiers and peer links", () => {
    const band = main.querySelector("section[aria-labelledby='founder-levels']")!;
    expect(band).not.toBeNull();
    expect(band.querySelectorAll("[data-tier]")).toHaveLength(6);
    expect(band.querySelectorAll("[data-level-track]")).toHaveLength(2);
    expect(text(band)).toContain("Level 0 Trailhead");
    expect(text(band)).toContain("no private $$ shown");
  });

  it("points to the Slack and the newsletter to hear first", () => {
    expect(main.querySelector(`a[href="${WAYS_IN.slack}"]`)).not.toBeNull();
    expect(main.querySelector(`a[href="${WAYS_IN.newsletter}"]`)).not.toBeNull();
  });
});

describe.each(Object.keys(PAGES) as PageKey[])("%s page, every page rule", (key) => {
  const page = doc(key);

  it("uses L12's buttons and cards: no stone button beside a gold one, every teaser a hall card", () => {
    const main = page.querySelector("main")!;
    expect(main.querySelectorAll(".btn--stone")).toHaveLength(0);
    for (const el of main.querySelectorAll("[data-way], [data-region], [data-keeper], [data-teaser], [data-channel]")) {
      expect(el.classList.contains("hall-card"), el.outerHTML.slice(0, 80)).toBe(true);
    }
  });

  it("links only to pages that exist or that another lane builds, and to known outside hosts", () => {
    for (const a of page.querySelectorAll("a[href]")) {
      const href = a.getAttribute("href")!;
      if (href.startsWith("#")) continue;
      const url = new URL(href, "https://coloradostartups.org/");
      if (url.origin !== "https://coloradostartups.org") {
        expect(url.protocol, href).toBe("https:");
        expect(EXTERNAL_HOSTS.has(url.hostname), href).toBe(true);
        continue;
      }
      const file = path.join(DIST_DIR, url.pathname, url.pathname.endsWith("/") ? "index.html" : "");
      const built = existsSync(file) && statSync(file).isFile();
      expect(
        built ||
          OTHER_LANE_ROUTES.has(url.pathname) ||
          OFF_SITE_SHORT_LINKS.has(url.pathname) ||
          WORKER_QUEST_GO_ROUTES.has(url.pathname),
        href,
      ).toBe(true);
    }
  });

  it("passes axe (structure and ARIA; color contrast runs in the browser)", async () => {
    document.documentElement.innerHTML = page.documentElement.innerHTML;
    document.documentElement.setAttribute("lang", page.documentElement.getAttribute("lang") ?? "");
    const results = await axe.run(document, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});

// Goal, from the L1 lane file: each page ships at most 75 KB of gzipped
// first-party JavaScript. Third-party scripts (Turnstile) load at run time and
// are not in dist/, so they are outside this count.
const JS_BUDGET_BYTES = 75 * 1024;

function jsGraph(entries: string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...entries];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file) || !existsSync(file)) continue;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const m of source.matchAll(/(?:import|from)\s*\(?\s*["'](\.{1,2}\/[^"']+\.js)["']/g)) {
      queue.push(path.resolve(path.dirname(file), m[1]!));
    }
  }
  return seen;
}

describe.each(Object.keys(PAGES) as PageKey[])("%s page JavaScript", (key) => {
  it("fits the 75 KB gzipped goal", () => {
    const page = doc(key);
    const entries = [...page.querySelectorAll('script[src], link[rel="modulepreload"][href]')]
      .map((el) => el.getAttribute("src") ?? el.getAttribute("href")!)
      .filter((src) => src.startsWith("/"))
      .map((src) => path.join(DIST_DIR, src));
    let total = 0;
    for (const file of jsGraph(entries)) total += gzipSync(readFileSync(file)).length;
    expect(total).toBeLessThanOrEqual(JS_BUDGET_BYTES);
  });
});
