// DOM verification for universal top-of-<main> <PageQuestHeader /> across
// EVERY built page in dist/, the 9 hub quest headers, the 12 custom 3D hero
// pages, the shared Resources / Perks / Guides top switcher, and the compact
// $2.4M+ Perks highlight on /ecosystem-canvas/.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { resolvePageQuestHeader } from "../../src/lib/colympus/page-quest-header";
import { HUB_QUESTS, type HubQuestId } from "../../src/lib/colympus/quests";
import { axeViolations } from "./l9/axe";
import { builtPages, DIST_DIR, readDist, SITE_DIR } from "./pages";

const openPerks = JSON.parse(
  readFileSync(path.resolve(SITE_DIR, "..", "data", "perks", "open-perks.json"), "utf8"),
) as unknown[];

const doc = (file: string) => new DOMParser().parseFromString(readDist(file), "text/html");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const prevNonScript = (el: Element): Element | null => {
  let cur = el.previousElementSibling;
  while (cur?.tagName === "SCRIPT") cur = cur.previousElementSibling;
  return cur;
};

const CUSTOM_HERO_ROUTES = new Set([
  "/",
  "/connect/",
  "/assistwen-app/",
  "/calendriel-app/",
  "/gameia-app/",
  "/guildalf-app/",
  "/leaderbeard-app/",
  "/legallas-app/",
  "/linken-app/",
  "/perkules-app/",
  "/resourzeus-app/",
  "/webseidon-app/",
]);

const HUB_FILES: readonly { hub: HubQuestId; file: string }[] = [
  { hub: "regions", file: "regions/index.html" },
  { hub: "startups", file: "startups/index.html" },
  { hub: "investors", file: "investors/index.html" },
  { hub: "sponsors", file: "sponsors/index.html" },
  { hub: "mentors", file: "mentors/index.html" },
  { hub: "ecosystem-canvas", file: "ecosystem-canvas/index.html" },
  { hub: "perks", file: "perks/index.html" },
  { hub: "startup-credits", file: "startup-credits/index.html" },
  { hub: "event-calendar", file: "event-calendar/index.html" },
  { hub: "contributors", file: "contributors/index.html" },
];

const KEY_NON_HUB_PAGES: readonly { file: string; character: string; questId?: string; disclosure: string }[] = [
  { file: "leaderboards/index.html", character: "leaderbeard", questId: "explore_leaderboards", disclosure: "Leaderbeard · Hero Agent" },
  { file: "angel-investors/index.html", character: "leaderbeard", questId: "karma_angel_investors", disclosure: "Leaderbeard · Hero Agent" },
  { file: "economic-development/index.html", character: "leaderbeard", questId: "karma_economic_development", disclosure: "Leaderbeard · Hero Agent" },
  { file: "map/index.html", character: "gameia", questId: "explore_map", disclosure: "Gameia · Hero Agent" },
  { file: "guides/index.html", character: "resourzeus", questId: "explore_resources", disclosure: "Resourzeus · Hero Agent" },
  { file: "founders/index.html", character: "guildalf", questId: "founders_guild_apply", disclosure: "Guildalf · Hero Agent" },
  { file: "account/index.html", character: "leaderbeard", questId: "claim_profile", disclosure: "Leaderbeard · Hero Agent" },
  { file: "privacy/index.html", character: "legallas", disclosure: "Legallas · Hero Agent (not a lawyer or law firm)" },
];

describe("Universal top-of-<main> quest header across all built pages", () => {
  it("starts every single built page in dist/ with either <PageQuestHeader> or an explicit custom 3D quest hero", { timeout: 60_000 }, () => {
    const pages = builtPages();
    expect(pages.length).toBeGreaterThan(100);
    const failures: string[] = [];

    for (const page of pages) {
      if (page.isRedirect) continue;
      if (CUSTOM_HERO_ROUTES.has(page.route)) {
        const parsed = new DOMParser().parseFromString(page.html, "text/html");
        const main = parsed.querySelector("main");
        if (!main) {
          failures.push(`${page.route}: missing <main>`);
          continue;
        }
        if (parsed.querySelector("[data-page-quest-header]")) {
          failures.push(`${page.route}: custom hero route must not render duplicate <PageQuestHeader>`);
        }
        const firstSection = main.querySelector("section");
        if (!firstSection?.querySelector("[data-character-npc]")) {
          failures.push(`${page.route}: custom hero route missing [data-character-npc] inside first <section>`);
        }
      } else {
        const mainStart = page.html.search(/<main\b/i);
        if (mainStart === -1) {
          failures.push(`${page.route}: missing <main>`);
          continue;
        }
        const headerEnd = page.html.search(/<\/header>/i);
        const preMain = page.html.slice(headerEnd === -1 ? 0 : headerEnd + "</header>".length, mainStart);
        const parsed = new DOMParser().parseFromString(`<body>${preMain}<main></main></body>`, "text/html");
        const main = parsed.querySelector("main")!;
        const beforeMain = prevNonScript(main);
        if (!beforeMain?.matches("aside[data-page-quest-header]")) {
          failures.push(`${page.route}: element before <main> is ${beforeMain?.tagName ?? "null"}, expected aside[data-page-quest-header]`);
        }
        if (page.html.slice(mainStart).includes("data-page-quest-header")) {
          failures.push(`${page.route}: <PageQuestHeader> must sit before <main>, not inside <main>`);
        }
      }
    }

    expect(failures).toEqual([]);
  });

  it("enforces strictly one CTA and zero manual quest completion controls across every built page in dist/", { timeout: 60_000 }, () => {
    const pages = builtPages();
    const failures: string[] = [];

    for (const page of pages) {
      if (page.isRedirect) continue;
      if (!/data-(?:pqh-complete|complete-quest|quest-claim|pqh-all|page-quest-header|npc-dialog)|acct-quest-actions/.test(page.html)) {
        continue;
      }
      const parsed = new DOMParser().parseFromString(page.html, "text/html");

      for (const forbidden of [
        "[data-pqh-complete]",
        "[data-complete-quest]",
        "[data-quest-claim]",
        "[data-pqh-all]",
      ]) {
        const count = parsed.querySelectorAll(forbidden).length;
        if (count > 0) failures.push(`${page.route}: found ${count} forbidden ${forbidden}`);
      }

      for (const dialog of parsed.querySelectorAll("dialog.pqh-parchment")) {
        const ctas = dialog.querySelectorAll(".pqh-parchment__buttons a, .pqh-parchment__buttons button");
        if (ctas.length !== 1) {
          failures.push(`${page.route}: pqh-parchment expected 1 CTA, found ${ctas.length}`);
        }
        const closeBtn = dialog.querySelector("[data-quest-close]");
        if (!closeBtn?.getAttribute("aria-label")) {
          failures.push(`${page.route}: pqh-parchment missing accessible [data-quest-close]`);
        }
      }

      for (const dialog of parsed.querySelectorAll("dialog.npc-parchment")) {
        const ctas = dialog.querySelectorAll(".npc-parchment__buttons a, .npc-parchment__buttons button");
        if (ctas.length > 1) {
          failures.push(`${page.route}: npc-parchment expected <= 1 CTA, found ${ctas.length}`);
        }
        const closeBtn = dialog.querySelector("[data-npc-close]");
        if (!closeBtn?.getAttribute("aria-label")) {
          failures.push(`${page.route}: npc-parchment missing accessible [data-npc-close]`);
        }
      }

      if (page.route === "/account/") {
        for (const actions of parsed.querySelectorAll(".acct-quest-actions")) {
          const links = actions.querySelectorAll("a");
          const buttons = actions.querySelectorAll("button");
          if (links.length !== 1 || buttons.length !== 0) {
            failures.push(`/account/: acct-quest-actions expected 1 link & 0 buttons, got ${links.length} links / ${buttons.length} buttons`);
          }
        }
      }
    }

    expect(failures).toEqual([]);
  });

  it.each(KEY_NON_HUB_PAGES)(
    "$file starts with $character's quest header, unique IDs, zero <img>/<canvas>, and light-only mode",
    ({ file, character, questId, disclosure }) => {
      const html = readDist(file);
      const page = new DOMParser().parseFromString(html, "text/html");
      const main = page.querySelector("main")!;
      const header = prevNonScript(main) as HTMLElement | null;
      expect(header?.matches("aside[data-page-quest-header]"), file).toBe(true);
      expect(main.querySelector("[data-page-quest-header]"), file).toBeNull();
      expect(header!.dataset.questCharacter, file).toBe(character);
      if (questId) expect(header!.dataset.questId, file).toBe(questId);
      expect(text(header!.querySelector(".pqh__disclosure")), file).toBe(disclosure);
      expect(header!.querySelectorAll("img, canvas, svg[role='img'], [role='img'], h1, h2, h3, h4, h5, h6, .btn--stone"), file).toHaveLength(0);
      expect(header!.getAttribute("style") ?? "", file).toContain("--pqh-poster: url(\"/art/avatars/");
      expect(header!.querySelector("[data-pqh-beacon]")?.textContent?.trim(), file).toBe("!");
      expect(header!.querySelectorAll("[data-quest-open]").length, file).toBeGreaterThanOrEqual(2);
      expect(header!.querySelector("dialog#pqh-dialog[data-quest-dialog][hidden]"), file).not.toBeNull();

      const allIds = [...page.querySelectorAll("[id]")].map((el) => el.id);
      const dupes = allIds.filter((id, i) => allIds.indexOf(id) !== i);
      expect(dupes, `${file} duplicate IDs`).toEqual([]);

      expect(page.querySelector('meta[name="color-scheme"]')?.getAttribute("content")).toBe("only light");
      expect(html).not.toMatch(/#000(?:000)?\b|prefers-color-scheme\s*:\s*dark/i);
    },
  );
});

describe("Colympus quest givers and high-tech parchment across hub pages", () => {
  it.each(HUB_FILES)("$hub ($file) starts with its interactive top quest header and high-tech parchment in light mode", ({ hub, file }) => {
    const html = readDist(file);
    const page = new DOMParser().parseFromString(html, "text/html");
    const main = page.querySelector("main")!;
    const quest = HUB_QUESTS[hub];
    const banners = page.querySelectorAll(`[data-colympus-quest="${hub}"]`);
    expect(banners, hub).toHaveLength(1);
    const banner = banners[0]!;
    expect(banner, `${hub} must immediately precede <main>`).toBe(prevNonScript(main));
    expect(main.querySelector(`[data-colympus-quest="${hub}"]`), hub).toBeNull();
    expect(banner.matches("aside[data-page-quest-header]"), hub).toBe(true);
    expect(banner.getAttribute("data-colympus-character")).toBe(quest.teammateSlug);

    const beacon = banner.querySelector("[data-pqh-beacon]");
    expect(beacon?.textContent?.trim()).toBe("!");
    expect(banner.querySelectorAll("[data-quest-open]").length).toBeGreaterThanOrEqual(2);

    // Zero SSR <img> / <canvas> so LCP and Core-register zero-art checks remain clean.
    expect(banner.querySelectorAll("img, canvas, svg[role='img'], [role='img']")).toHaveLength(0);
    expect(banner.getAttribute("style") ?? "").toContain(`--pqh-poster: url("/art/avatars/${quest.teammateSlug}-256.webp")`);

    const dialog = banner.querySelector<HTMLDialogElement>("dialog[data-quest-dialog]");
    expect(dialog, hub).not.toBeNull();
    expect(dialog!.hasAttribute("hidden")).toBe(true);
    const dialogText = text(dialog);
    expect(dialogText).toContain("The Task");
    expect(dialogText).toContain("Why Do It");
    expect(dialogText).toContain("Reward");
    expect(dialogText).toContain(quest.reward);
    expect(dialogText).toContain(quest.whyDoIt);
    expect(dialogText).toContain("· Hero Agent");
    const expectedSpec = resolvePageQuestHeader(`/${hub === "event-calendar" ? "event-calendar" : hub}/`);
    expect(dialog!.querySelector(`a[href="${expectedSpec.ctaHref}"]`), `${hub} cta`).not.toBeNull();
    const closeBtn = dialog!.querySelector("[data-quest-close]");
    expect(closeBtn, `${hub} close btn`).not.toBeNull();
    expect(closeBtn!.getAttribute("aria-label"), `${hub} close label`).toBeTruthy();

    expect(quest.model3d, `${hub} defines model3d`).toBeTruthy();
    const stage = banner.querySelector(`[data-quest-model="${quest.model3d}"]`);
    expect(stage, `${hub} 3D stage`).not.toBeNull();
    expect(existsSync(path.join(DIST_DIR, quest.model3d!.replace(/^\//, ""))), quest.model3d).toBe(true);

    const bannerText = text(banner);
    expect(bannerText).toContain("· Hero Agent");
    expect(bannerText).toContain(quest.questTitle);
    expect(banner.querySelector(".btn--stone")).toBeNull();
    expect(banner.querySelectorAll("h1, h2, h3, h4, h5, h6")).toHaveLength(0);

    expect(page.querySelector('meta[name="color-scheme"]')?.getAttribute("content")).toBe("only light");
    expect(html).not.toMatch(/#000(?:000)?\b|prefers-color-scheme\s*:\s*dark/i);
    expect(banner.innerHTML).not.toMatch(/<!--/);
  });

  it("renders / with full-size 3D Webseidon MCP CharacterNpcStage instead of ColympusQuestBanner", () => {
    const html = readDist("index.html");
    const page = new DOMParser().parseFromString(html, "text/html");
    const main = page.querySelector("main")!;
    expect(main.querySelectorAll("[data-colympus-quest]")).toHaveLength(0);
    expect(main.querySelectorAll("[data-page-quest-header]")).toHaveLength(0);
    const npcs = main.querySelectorAll<HTMLElement>('[data-character-npc="webseidon"][data-npc-instance="home-mcp"]');
    expect(npcs).toHaveLength(1);
    const npc = npcs[0]!;
    const actor = npc.querySelector<HTMLAnchorElement>("[data-npc-open]");
    const modelUrl = actor?.dataset.npcModel ?? "";
    expect(modelUrl).toBe("/art/quests/webseidon.glb");
    expect(actor?.dataset.npcProp).toBe("trident");
    expect(existsSync(path.join(DIST_DIR, modelUrl.replace(/^\//, ""))), modelUrl).toBe(true);
    const dialog = main.querySelector<HTMLDialogElement>("#npc-quest-dialog-home-mcp");
    expect(dialog).not.toBeNull();
    expect(dialog!.hasAttribute("hidden")).toBe(true);
    expect(dialog!.querySelector('a[href="/connect/"]')).not.toBeNull();
    expect(dialog!.querySelector("[data-npc-close]")).not.toBeNull();
    expect(main.querySelector("#npc-quest-dialog-home-hero")).not.toBe(dialog);
    const section = npc.closest("section")!;
    expect(section.querySelectorAll("[data-disclosure]")).toHaveLength(0);
    expect(text(dialog!.querySelector(".npc-parchment__giver"))).toBe("Webseidon · Hero Agent");
  });

  it("renders /founders/ with top Guildalf PageQuestHeader and full-size 3D Guildalf CharacterNpcStage", () => {
    const html = readDist("founders/index.html");
    const page = new DOMParser().parseFromString(html, "text/html");
    const main = page.querySelector("main")!;
    expect(prevNonScript(main)?.matches('aside[data-page-quest-header][data-quest-character="guildalf"]')).toBe(true);
    expect(main.querySelector("[data-page-quest-header]")).toBeNull();
    expect(main.querySelectorAll('[data-colympus-quest="founders"]')).toHaveLength(0);
    const npcs = main.querySelectorAll<HTMLElement>('[data-character-npc="guildalf"][data-npc-instance="founders-guildalf"]');
    expect(npcs).toHaveLength(1);
    const npc = npcs[0]!;
    const actor = npc.querySelector<HTMLAnchorElement>("[data-npc-open]");
    const modelUrl = actor?.dataset.npcModel ?? "";
    expect(modelUrl).toBe("/art/quests/guildalf.glb");
    expect(existsSync(path.join(DIST_DIR, modelUrl.replace(/^\//, ""))), modelUrl).toBe(true);
    const dialog = main.querySelector<HTMLDialogElement>("#npc-quest-dialog-founders-guildalf");
    expect(dialog).not.toBeNull();
    expect(dialog!.hasAttribute("hidden")).toBe(true);
    expect(dialog!.querySelector('a[href="#waitlist"]')).not.toBeNull();
    expect(dialog!.querySelector("[data-npc-close]")).not.toBeNull();
    const visibleDisclosure = [...main.querySelectorAll("[data-disclosure]")].find((el) => !el.closest("dialog, [hidden]"));
    expect(text(visibleDisclosure)).toBe("Guildalf is a Hero Agent.");
    expect(text(dialog!.querySelector(".npc-parchment__disclosure"))).toBe("Guildalf is a Hero Agent.");
  });

  it("keeps external startup, investor, sponsor, and mentor marks clean", () => {
    const cleanSelectors: readonly { file: string; selector: string; required: boolean }[] = [
      { file: "startups/index.html", selector: "#startup-table", required: true },
      { file: "investors/index.html", selector: ".investor-card", required: true },
      { file: "sponsors/index.html", selector: ".sponsor-card", required: true },
      { file: "sponsors/index.html", selector: ".wall", required: false },
      { file: "mentors/index.html", selector: ".mentor-card", required: true },
    ];
    for (const { file, selector, required } of cleanSelectors) {
      const page = doc(file);
      const targets = page.querySelectorAll(selector);
      if (required) expect(targets.length, `${file} ${selector}`).toBeGreaterThan(0);
      for (const el of targets) {
        expect(
          el.querySelectorAll("[data-colympus-quest], [data-page-quest-header], [data-quest-pic], [data-portrait], img[src*='/art/brand/'], img[src*='/art/avatars/']"),
          `${file} ${selector}`,
        ).toHaveLength(0);
      }
    }
  });

  it("preserves Decision 17 isolation on /startups/ and /sponsors/", () => {
    for (const file of ["startups/index.html", "sponsors/index.html"]) {
      const mainText = text(doc(file).querySelector("main")).toLowerCase();
      expect(mainText, file).not.toContain("investor");
    }
  });

  it("passes axe-core checks on representative updated hub and non-hub pages", { timeout: 60_000 }, async () => {
    for (const file of [
      "leaderboards/index.html",
      "angel-investors/index.html",
      "privacy/index.html",
      "startups/index.html",
      "sponsors/index.html",
      "mentors/index.html",
      "ecosystem-canvas/index.html",
      "perks/index.html",
      "startup-credits/index.html",
    ]) {
      expect(await axeViolations(readDist(file)), file).toEqual([]);
    }
  });
});

describe("Resources / Perks / Credits / Guides top switcher and $2.4M+ highlight", () => {
  it.each([
    { file: "ecosystem-canvas/index.html", currentHref: "/ecosystem-canvas/" },
    { file: "perks/index.html", currentHref: "/perks/" },
    { file: "startup-credits/index.html", currentHref: "/startup-credits/" },
    { file: "guides/index.html", currentHref: "/guides/" },
  ])("$file renders the shared switcher with aria-current on $currentHref", ({ file, currentHref }) => {
    const page = doc(file);
    const nav = page.querySelector("main [data-resources-switcher]");
    expect(nav, file).not.toBeNull();
    const links = [...nav!.querySelectorAll<HTMLAnchorElement>("a[href]")];
    expect(links.map((a) => [text(a), a.getAttribute("href")])).toEqual([
      ["Resources", "/ecosystem-canvas/"],
      ["Perks", "/perks/"],
      ["Credits", "/startup-credits/"],
      ["Guides", "/guides/"],
    ]);
    const current = links.filter((a) => a.getAttribute("aria-current") === "page");
    expect(current).toHaveLength(1);
    expect(current[0]!.getAttribute("href")).toBe(currentHref);
  });

  it("/ecosystem-canvas/ displays a compact $2.4M+ Perks highlight matching open-perks.json", () => {
    const page = doc("ecosystem-canvas/index.html");
    const highlight = page.querySelector("main [data-perks-highlight]");
    expect(highlight).not.toBeNull();
    const content = text(highlight);
    expect(content).toContain("$2.4M+");
    expect(content).toContain(`${openPerks.length} verified`);
    expect(highlight!.querySelector('a[href="/perks/"]')).not.toBeNull();
    expect(highlight!.querySelector('a[href="/startup-credits/"]')).not.toBeNull();
    expect(content).not.toMatch(/Canvas/i);
  });
});
