import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { DIST_DIR, readDist, SITE_DIR } from "../pages";

const homeHtml = readDist("index.html");
const home = new DOMParser().parseFromString(homeHtml, "text/html");
const main = home.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const readSource = (rel: string) => readFileSync(path.join(SITE_DIR, rel), "utf8");

const EXPECTED_GIVERS = [
  {
    instanceId: "home-connect",
    slug: "webseidon",
    label: "Webseidon · Hero Agent",
    prop: "trident",
    modelUrl: "/art/quests/webseidon.glb",
    posterSrc: "/art/avatars/webseidon-256.webp",
    defer: false,
    ctaHref: "/connect/",
  },
  {
    instanceId: "home-contribute",
    slug: "guildalf",
    label: "Guildalf · Hero Agent",
    prop: "staff",
    modelUrl: "/art/quests/guildalf.glb",
    posterSrc: "/art/avatars/guildalf-256.webp",
    defer: false,
    ctaHref: "/contribute/",
  },
  {
    instanceId: "home-search",
    slug: "assistwen",
    label: "Assistwen · Hero Agent",
    prop: "ledger",
    modelUrl: "/art/quests/assistwen.glb",
    posterSrc: "/art/avatars/assistwen-256.webp",
    defer: true,
    ctaHref: "/ask/",
  },
  {
    instanceId: "home-resourcus",
    slug: "resourzeus",
    label: "Resourzeus · Hero Agent",
    prop: "scroll",
    modelUrl: "/art/quests/resourzeus.glb",
    posterSrc: "/art/avatars/resourzeus-256.webp",
    defer: true,
    ctaHref: "/ask/#resourcus",
  },
  {
    instanceId: "home-colympus",
    slug: "gameia",
    label: "Gameia · Hero Agent",
    prop: "prism",
    modelUrl: "/art/quests/gameia.glb",
    posterSrc: "/art/avatars/gameia-256.webp",
    defer: true,
    ctaHref: "/colympus/",
  },
] as const;

describe("Homepage Bottom Band: 5 Full-Body 3D Quest Givers (HQ1)", () => {
  const section = main.querySelector<HTMLElement>("section#quest-givers[data-home-quest-givers]")!;
  const cards = [...section.querySelectorAll<HTMLElement>("[data-home-quest-giver]")];

  it("renders all 5 quest givers in order with valid GLBs, medallions, defer3D on 2..4, and one motion toggle", () => {
    expect(section).not.toBeNull();
    expect(section.getAttribute("aria-labelledby")).toBe("ask");
    expect(section.querySelector("h2#ask")?.textContent?.trim()).toBe("Quest Givers");
    expect(cards.map((c) => c.dataset.homeQuestGiver)).toEqual(EXPECTED_GIVERS.map((g) => g.instanceId));

    const motionToggles = section.querySelectorAll<HTMLButtonElement>("button[data-hqg-motion-toggle]");
    expect(motionToggles).toHaveLength(1);
    expect(motionToggles[0]!.textContent?.trim()).toBe("Pause 3D motion");
    expect(motionToggles[0]!.getAttribute("aria-pressed")).toBe("false");

    for (const spec of EXPECTED_GIVERS) {
      const card = section.querySelector<HTMLElement>(`[data-home-quest-giver="${spec.instanceId}"]`)!;
      expect(text(card.querySelector(".hqg__role"))).toBe(spec.label);

      const npc = card.querySelector<HTMLElement>(
        `[data-character-npc="${spec.slug}"][data-npc-instance="${spec.instanceId}"]`,
      );
      expect(npc, spec.instanceId).not.toBeNull();

      const actor = npc!.querySelector<HTMLAnchorElement>("[data-npc-open]");
      expect(actor?.dataset.npcModel, spec.instanceId).toBe(spec.modelUrl);
      expect(actor?.dataset.npcProp, spec.instanceId).toBe(spec.prop);
      expect(actor?.getAttribute("href"), spec.instanceId).toBe(spec.ctaHref);
      expect(existsSync(path.join(DIST_DIR, spec.modelUrl.replace(/^\//, ""))), spec.modelUrl).toBe(true);

      if (spec.defer) {
        expect(actor?.getAttribute("data-npc-defer"), spec.instanceId).toBe("interaction");
      } else {
        expect(actor?.hasAttribute("data-npc-defer"), spec.instanceId).toBe(false);
      }

      const img = npc!.querySelector<HTMLImageElement>("img.npc-stage__fallback--medallion");
      expect(img, spec.instanceId).not.toBeNull();
      expect(img?.getAttribute("src"), spec.instanceId).toBe(spec.posterSrc);
      expect(img?.getAttribute("loading"), spec.instanceId).toBe("lazy");
      expect(img?.getAttribute("fetchpriority"), spec.instanceId).not.toBe("high");
      expect(existsSync(path.join(DIST_DIR, spec.posterSrc.replace(/^\//, ""))), spec.posterSrc).toBe(true);

      const dialog = card.querySelector<HTMLDialogElement>("dialog[data-npc-dialog]");
      expect(dialog, spec.instanceId).not.toBeNull();
      expect(dialog!.getAttribute("closedby"), spec.instanceId).toBe("any");
      expect(text(dialog!.querySelector(".npc-parchment__giver")), spec.instanceId).toBe(spec.label);
      expect(dialog!.querySelector("[data-npc-close]"), spec.instanceId).not.toBeNull();
    }
  });

  it("keeps clean Hero Agent labels with zero redundant disclosure filler lines inside #quest-givers", () => {
    expect(section.querySelectorAll("[data-disclosure]")).toHaveLength(0);
    expect(section.querySelectorAll(".npc-parchment__disclosure")).toHaveLength(0);
    expect(text(section)).not.toContain("powered by AI");
    expect(text(section)).not.toContain("People verify submissions");
  });

  it("keeps 0 duplicate DOM/SVG IDs across the entire homepage, including all 13 CharacterNpcStage instances", () => {
    const allStages = [...main.querySelectorAll<HTMLElement>("[data-character-npc]")];
    expect(allStages).toHaveLength(13);
    expect(allStages.map((el) => el.dataset.npcInstance)).toEqual([
      "home-hero",
      "home-leaderbeard",
      "home-resourzeus",
      "home-perkules-perks",
      "home-calendriel",
      "home-linken",
      "home-perkules-programs",
      "home-mcp",
      "home-connect",
      "home-contribute",
      "home-search",
      "home-resourcus",
      "home-colympus",
    ]);

    const allIds = [...home.querySelectorAll("[id]")].map((el) => el.id);
    const duplicates = allIds.filter((id, i) => allIds.indexOf(id) !== i);
    expect(duplicates).toEqual([]);

    for (const prefix of ["npc-quest-dialog", "npc-quest-title", "npc-mark-grad"]) {
      const gameiaIds = ["home-hero", "home-mcp", "home-colympus"].map((inst) => `${prefix}-${inst}`);
      expect(new Set(gameiaIds).size).toBe(3);
      for (const id of gameiaIds) expect(home.getElementById(id), id).not.toBeNull();

      const resourzeusIds = ["home-resourzeus", "home-resourcus"].map((inst) => `${prefix}-${inst}`);
      expect(new Set(resourzeusIds).size).toBe(2);
      for (const id of resourzeusIds) expect(home.getElementById(id), id).not.toBeNull();

      const perkulesIds = ["home-perkules-perks", "home-perkules-programs"].map((inst) => `${prefix}-${inst}`);
      expect(new Set(perkulesIds).size).toBe(2);
      for (const id of perkulesIds) expect(home.getElementById(id), id).not.toBeNull();
    }
  });

  it("wires each quest giver dialog to its target route, MCP endpoint, and required search form", () => {
    const connectCard = section.querySelector<HTMLElement>('[data-home-quest-giver="home-connect"]')!;
    expect(connectCard.querySelector("code")?.textContent?.trim()).toBe("https://coloradostartups.org/mcp");
    const connectCta = connectCard.querySelector<HTMLAnchorElement>('a.btn--gold[href="/connect/"]');
    expect(connectCta?.getAttribute("data-track")).toBe("connect_click");
    expect(connectCta?.getAttribute("data-track-where")).toBe("home-ask");
    expect(connectCta?.getAttribute("data-track-target")).toBe("connect-page");
    expect(connectCard.querySelector('a[href="/account/#preferences"]')).not.toBeNull();

    const contributeCard = section.querySelector<HTMLElement>('[data-home-quest-giver="home-contribute"]')!;
    expect(contributeCard.querySelector('a.btn--gold[href="/contribute/"]')).not.toBeNull();

    const searchCard = section.querySelector<HTMLElement>('[data-home-quest-giver="home-search"]')!;
    const form = searchCard.querySelector<HTMLFormElement>('form[action="/ask/"][method="get"][role="search"]');
    expect(form).not.toBeNull();
    const input = form!.querySelector<HTMLInputElement>("input#home-q[name='q'][type='search']");
    expect(input).not.toBeNull();
    expect(input!.required).toBe(true);
    expect(input!.getAttribute("enterkeyhint")).toBe("search");
    const submitBtn = form!.querySelector<HTMLButtonElement>('button[type="submit"]');
    expect(submitBtn?.getAttribute("data-track")).toBe("ask_used");
    expect(submitBtn?.getAttribute("data-track-where")).toBe("home-ask");
    expect(submitBtn?.getAttribute("data-track-kind")).toBe("search");
    expect(searchCard.querySelector("a.npc-parchment__accept")).toBeNull();

    const resourcusCard = section.querySelector<HTMLElement>('[data-home-quest-giver="home-resourcus"]')!;
    const resourcusCta = resourcusCard.querySelector<HTMLAnchorElement>('a.btn--gold[href="/ask/#resourcus"]');
    expect(resourcusCta?.getAttribute("data-track")).toBe("ask_used");
    expect(resourcusCta?.getAttribute("data-track-where")).toBe("home-ask");
    expect(resourcusCta?.getAttribute("data-track-kind")).toBe("resourcus");

    const colympusCard = section.querySelector<HTMLElement>('[data-home-quest-giver="home-colympus"]')!;
    expect(colympusCard.querySelector('a.btn--gold[href="/colympus/"]')).not.toBeNull();
  });

  it("provides a unique #resourcus anchor on /ask/ wrapping ResourcusPanel (website#510)", () => {
    const askDoc = new DOMParser().parseFromString(readDist("ask/index.html"), "text/html");
    const anchors = askDoc.querySelectorAll("#resourcus");
    expect(anchors).toHaveLength(1);
    expect(anchors[0]!.getAttribute("aria-label")).toBe("Ask Resourcus");
    expect(text(anchors[0])).toContain("Ask Resourcus");

    const askIds = [...askDoc.querySelectorAll("[id]")].map((el) => el.id);
    expect(askIds.filter((id, i) => askIds.indexOf(id) !== i)).toEqual([]);
  });

  it("keeps HomeQuestGivers light-only, script-safe, and axe-clean", async () => {
    for (const file of [
      "src/components/home/sections/HomeQuestGivers.astro",
      "src/components/home/home-quest-givers.ts",
      "src/components/home/home-quest-givers.client.ts",
    ]) {
      const src = readSource(file);
      expect(src, file).not.toContain("prefers-color-scheme: dark");
      expect(src, file).not.toContain('[data-theme="dark"]');
      expect(src.toUpperCase(), file).not.toContain("#000A33");
      expect(src, file).not.toContain("is:inline");
    }
    expect(section.outerHTML).not.toMatch(/\son[a-z]+=/i);

    const results = await axe.run(section, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
