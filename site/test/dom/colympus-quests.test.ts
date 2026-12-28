// DOM verification for Colympus character quest guide banners across hub pages,
// the shared Resources / Perks / Guides top switcher, and the compact $2.4M+
// Perks highlight on /ecosystem-canvas/.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { HUB_QUESTS, type HubQuestId } from "../../src/lib/colympus/quests";
import { axeViolations } from "./l9/axe";
import { DIST_DIR, readDist, SITE_DIR } from "./pages";

const openPerks = JSON.parse(
  readFileSync(path.resolve(SITE_DIR, "..", "data", "perks", "open-perks.json"), "utf8"),
) as unknown[];

const doc = (file: string) => new DOMParser().parseFromString(readDist(file), "text/html");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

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

describe("Colympus quest givers and high-tech parchment across hub pages", () => {
  it.each(HUB_FILES)("$hub ($file) renders its interactive Quest Giver and high-tech parchment in light mode", ({ hub, file }) => {
    const html = readDist(file);
    const page = new DOMParser().parseFromString(html, "text/html");
    const main = page.querySelector("main")!;
    const quest = HUB_QUESTS[hub];
    const banners = main.querySelectorAll(`[data-colympus-quest="${hub}"]`);
    expect(banners, hub).toHaveLength(1);
    const banner = banners[0]!;
    expect(banner.getAttribute("data-colympus-character")).toBe(quest.teammateSlug);

    const beacon = banner.querySelector(".quest-stage__beacon");
    expect(beacon?.textContent?.trim()).toBe("!");
    expect(banner.querySelectorAll("[data-quest-open]").length).toBeGreaterThanOrEqual(2);

    const img = banner.querySelector("img");
    expect(img, hub).not.toBeNull();
    expect(img!.getAttribute("loading")).toBe("lazy");
    expect(img!.getAttribute("fetchpriority")).not.toBe("high");
    expect(img!.getAttribute("width")).toBe("112");
    expect(img!.getAttribute("height")).toBe("112");
    expect(img!.getAttribute("alt")).toContain("Hero Agent");

    const src = img!.getAttribute("src") ?? "";
    expect(existsSync(path.join(DIST_DIR, src.replace(/^\//, ""))), src).toBe(true);
    for (const entry of (img!.getAttribute("srcset") ?? "").split(", ")) {
      const url = entry.trim().split(" ")[0] ?? "";
      expect(existsSync(path.join(DIST_DIR, url.replace(/^\//, ""))), url).toBe(true);
    }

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
    expect(dialog!.querySelector(`a[href="${quest.ctaHref}"]`)).not.toBeNull();
    expect(dialog!.querySelector("[data-quest-close]")).not.toBeNull();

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

  it("renders /founders/ with full-size 3D Guildalf CharacterNpcStage instead of ColympusQuestBanner", () => {
    const html = readDist("founders/index.html");
    const page = new DOMParser().parseFromString(html, "text/html");
    const main = page.querySelector("main")!;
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
          el.querySelectorAll("[data-colympus-quest], [data-quest-pic], [data-portrait], img[src*='/art/brand/'], img[src*='/art/avatars/']"),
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

  it("passes axe-core checks on representative updated hub pages", { timeout: 60_000 }, async () => {
    for (const file of ["startups/index.html", "sponsors/index.html", "mentors/index.html", "ecosystem-canvas/index.html", "perks/index.html", "startup-credits/index.html"]) {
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
