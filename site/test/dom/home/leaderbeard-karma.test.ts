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

describe("Homepage Band 3: Leaderbeard 7-Quest Karma Guide + 5-Box Explore Row", () => {
  const band3 = main.querySelector<HTMLElement>("section#karma-quests[data-leaderbeard-karma]")!;
  const explore = main.querySelector<HTMLElement>("section:has(> .wrap > ul.explore-grid)")!;

  it("places Leaderbeard Band 3 right after Where and directly above Explore", () => {
    const sections = [...main.children].filter((el) => el.matches("section"));
    const where = main.querySelector<HTMLElement>("section.where-band")!;
    expect(where).not.toBeNull();
    expect(band3).not.toBeNull();
    expect(explore).not.toBeNull();
    const whereIdx = sections.indexOf(where);
    expect(whereIdx).toBeGreaterThanOrEqual(0);
    expect(sections[whereIdx + 1]).toBe(band3);
    expect(sections[whereIdx + 2]).toBe(explore);
  });

  it("renders full-size 3D Leaderbeard with spyglass prop, reduced-motion fallback, and clean Hero Agent label", () => {
    const npc = band3.querySelector<HTMLElement>(
      '[data-character-npc="leaderbeard"][data-npc-instance="home-leaderbeard"]',
    );
    expect(npc).not.toBeNull();
    const actor = npc?.querySelector<HTMLAnchorElement>("[data-npc-open]");
    expect(actor?.dataset.npcModel).toBe("/art/quests/leaderbeard.glb");
    expect(actor?.dataset.npcProp).toBe("spyglass");
    expect(existsSync(path.join(DIST_DIR, "art/quests/leaderbeard.glb"))).toBe(true);

    const img = npc?.querySelector<HTMLImageElement>("img.npc-stage__fallback--medallion");
    expect(img).not.toBeNull();
    expect(img?.getAttribute("src")).toBe("/art/avatars/leaderbeard-256.webp");
    expect(img?.getAttribute("loading")).toBe("lazy");
    expect(img?.getAttribute("fetchpriority")).not.toBe("high");
    expect(existsSync(path.join(DIST_DIR, "art/avatars/leaderbeard-256.webp"))).toBe(true);

    expect(band3.querySelector("[data-disclosure]")).toBeNull();
    expect(band3.querySelector(".npc-parchment__disclosure")).toBeNull();
    expect(text(band3)).not.toContain("powered by AI");
    expect(text(band3)).not.toContain("People verify submissions");
    expect(text(band3.querySelector(".npc-parchment__giver"))).toBe("Leaderbeard · Hero Agent");

    const ids = [...home.querySelectorAll("[id]")].map((el) => el.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  it("renders all 7 separate karma quests with single yellow Rate buttons, plain English copy, and #rate-karma links", () => {
    const expected = [
      { id: "karma_startups", href: "/startups/#rate-karma", file: "startups/index.html" },
      { id: "karma_investors", href: "/investors/#rate-karma", file: "investors/index.html" },
      { id: "karma_angel_investors", href: "/angel-investors/#rate-karma", file: "angel-investors/index.html" },
      { id: "karma_mentors", href: "/mentors/#rate-karma", file: "mentors/index.html" },
      { id: "karma_sponsors", href: "/sponsors/#rate-karma", file: "sponsors/index.html" },
      { id: "karma_economic_development", href: "/economic-development/#rate-karma", file: "economic-development/index.html" },
      { id: "karma_contributors", href: "/contributors/#rate-karma", file: "contributors/index.html" },
    ] as const;

    const cards = [...band3.querySelectorAll<HTMLElement>("[data-karma-quest-card]")];
    expect(cards).toHaveLength(7);
    expect(cards.map((c) => c.dataset.karmaQuestCard)).toEqual(expected.map((e) => e.id));
    expect(cards.map((c) => text(c.querySelector("h3")))).toEqual([
      "Startups",
      "Investors",
      "Angels",
      "Mentors",
      "Sponsors",
      "Agencies",
      "Contributors",
    ]);

    for (const tc of expected) {
      const card = band3.querySelector<HTMLElement>(`[data-karma-quest-card="${tc.id}"]`)!;
      expect(card.dataset.questState).toBe("pending");
      expect(card.querySelectorAll("a")).toHaveLength(1);
      expect(card.querySelector("[data-karma-quest-start]")).toBeNull();
      expect(text(card)).not.toContain("Start Quest");
      const rateBtn = card.querySelector<HTMLAnchorElement>(`[data-karma-quest-rate="${tc.id}"]`);
      expect(rateBtn?.tagName).toBe("A");
      expect(rateBtn?.hidden).toBe(false);
      expect(rateBtn?.getAttribute("href")).toBe(tc.href);
      expect(rateBtn?.classList.contains("btn")).toBe(true);
      expect(rateBtn?.classList.contains("btn--gold")).toBe(true);
      expect(rateBtn?.classList.contains("karma-quest-card__cta")).toBe(true);
      expect(text(rateBtn)).toBe("Rate →");
      expect(rateBtn?.getAttribute("aria-label")).toMatch(/^Rate .+$/);
      const statusBadge = card.querySelector<HTMLElement>(`[data-karma-quest-status="${tc.id}"]`);
      expect(statusBadge?.tagName).toBe("SPAN");
      expect(statusBadge?.hidden).toBe(true);

      const hubDoc = new DOMParser().parseFromString(readDist(tc.file), "text/html");
      const anchors = hubDoc.querySelectorAll("#rate-karma");
      expect(anchors, `${tc.file} #rate-karma`).toHaveLength(1);
    }

    const bodyText = text(band3);
    expect(bodyText).not.toContain("Bayesian");
    expect(bodyText).not.toContain("m = 10");
    expect(bodyText).not.toContain("salted hash");
    expect(readSource("src/components/home/sections/LeaderbeardKarma.astro")).toContain("5 verified ratings (10 for Contributors)");
    expect(text(band3)).toContain("5 verified ratings (10 for Contributors)");
    expect(text(band3.querySelector("[data-karma-quests-progress]"))).toBe("0 of 7 karma quests completed");
    expect(band3.querySelector("[data-karma-quests-bar]")?.getAttribute("aria-valuemax")).toBe("7");

    const mascots = [...band3.querySelectorAll<HTMLImageElement>("img.karma-ladder__portrait")];
    expect(mascots).toHaveLength(5);
    for (const img of mascots) {
      expect(img.getAttribute("src")).toMatch(/^\/art\/brand\/karma-tier-(titan|dwarf|gnome|gremlin|goblin)-512\.webp\?v=[0-9a-f]{8}$/);
      expect(img.getAttribute("loading")).toBe("lazy");
    }
  });

  it("renders the exact single 5-box Explore row with live counts", () => {
    const tiles = [...explore.querySelectorAll<HTMLAnchorElement>("ul.explore-grid a.explore")];
    expect(tiles.map((t) => [text(t.querySelector(".explore__label")), t.getAttribute("href")])).toEqual([
      ["Startups", "/startups/"],
      ["Investors", "/investors/"],
      ["Sponsors", "/sponsors/"],
      ["Mentors", "/mentors/"],
      ["Contributors", "/contributors/"],
    ]);
    for (const tile of tiles) {
      expect(Number(text(tile.querySelector(".explore__count")))).toBeGreaterThan(0);
    }
  });

  it("keeps Band 3 and Explore light-only, script-safe, and axe-clean", async () => {
    for (const file of [
      "src/components/home/sections/LeaderbeardKarma.astro",
      "src/components/home/sections/Explore.astro",
    ]) {
      const src = readSource(file);
      expect(src, file).not.toContain("prefers-color-scheme: dark");
      expect(src, file).not.toContain('[data-theme="dark"]');
      expect(src.toUpperCase(), file).not.toContain("#000A33");
      expect(src, file).not.toContain("is:inline");
    }
    expect(band3.outerHTML).not.toMatch(/\son[a-z]+=/i);
    expect(explore.outerHTML).not.toMatch(/\son[a-z]+=/i);

    const results = await axe.run([band3, explore], {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
