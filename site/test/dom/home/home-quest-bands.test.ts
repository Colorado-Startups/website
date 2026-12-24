import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { WAYS_IN } from "@cs/shared";
import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { DIST_DIR, readDist, SITE_DIR } from "../pages";

const homeHtml = readDist("index.html");
const home = new DOMParser().parseFromString(homeHtml, "text/html");
const main = home.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const readSource = (rel: string) => readFileSync(path.join(SITE_DIR, rel), "utf8");

const EXPECTED_BANDS = [
  {
    questId: "explore_resources",
    sectionId: "resources-quest",
    slug: "resourzeus",
    instanceId: "home-resourzeus",
    modelUrl: "/art/quests/resourzeus.glb",
    posterSrc: "/art/avatars/resourzeus-256.webp",
    prop: "scroll",
    surface: "section--band",
    flip: false,
    primaryHref: "/ecosystem-canvas/",
    secondaryHref: "/resourzeus-app/",
    external: false,
    disclosureName: "Resourzeus",
  },
  {
    questId: "explore_perks",
    sectionId: "perks-quest",
    slug: "perkules",
    instanceId: "home-perkules-perks",
    modelUrl: "/art/quests/perkules.glb",
    posterSrc: "/art/avatars/perkules-256.webp",
    prop: "coin",
    surface: "section--lit",
    flip: true,
    primaryHref: "/perks/?view=perks",
    secondaryHref: "/perkules-app/",
    external: false,
    disclosureName: "Perkules",
  },
  {
    questId: "explore_events",
    sectionId: "events-quest",
    slug: "calendriel",
    instanceId: "home-calendriel",
    modelUrl: "/art/quests/calendriel.glb",
    posterSrc: "/art/avatars/calendriel-256.webp",
    prop: "astrolabe",
    surface: "section--band",
    flip: false,
    primaryHref: "/event-calendar/",
    secondaryHref: "/calendriel-app/",
    external: false,
    disclosureName: "Calendriel",
  },
  {
    questId: "join_linkedin_group",
    sectionId: "linkedin-quest",
    slug: "linken",
    instanceId: "home-linken",
    modelUrl: "/art/characters/linken-ocarina.glb",
    posterSrc: "/art/avatars/linken-256.webp",
    prop: "ocarina",
    surface: "section--lit",
    flip: true,
    primaryHref: WAYS_IN["linkedin-group"],
    secondaryHref: "/linken-app/",
    external: true,
    disclosureName: "Linken",
  },
  {
    questId: "explore_credit_programs",
    sectionId: "credit-programs-quest",
    slug: "perkules",
    instanceId: "home-perkules-programs",
    modelUrl: "/art/quests/perkules.glb",
    posterSrc: "/art/avatars/perkules-256.webp",
    prop: "coin",
    surface: "section--band",
    flip: false,
    primaryHref: "/perks/?view=programs",
    secondaryHref: "/perkules-app/",
    external: false,
    disclosureName: "Perkules",
  },
] as const;

describe("Homepage Quest Bands: Resourzeus, Perkules (Perks & Programs), Calendriel & Linken", () => {
  const sections = [...main.children].filter((el) => el.matches("section"));
  const explore = main.querySelector<HTMLElement>("section:has(> .wrap > ul.explore-grid)")!;
  const homeQuest = main.querySelector<HTMLElement>("section.home-quest")!;
  const ask = main.querySelector<HTMLElement>("section[aria-labelledby='ask']")!;
  const keepers = main.querySelector<HTMLElement>("section.keepers")!;
  const bands = [...main.querySelectorAll<HTMLElement>("section[data-home-quest-band]")];

  it("renders all 5 bands in order with the two Perkules bands spaced apart and alternating surfaces", () => {
    expect(bands).toHaveLength(5);
    expect(bands.map((b) => b.dataset.homeQuestBand)).toEqual(EXPECTED_BANDS.map((e) => e.questId));

    const perksIdx = bands.findIndex((b) => b.dataset.homeQuestBand === "explore_perks");
    const programsIdx = bands.findIndex((b) => b.dataset.homeQuestBand === "explore_credit_programs");
    expect(programsIdx - perksIdx).toBeGreaterThanOrEqual(3);

    const exploreIdx = sections.indexOf(explore);
    expect(exploreIdx).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < EXPECTED_BANDS.length; i += 1) {
      const band = bands[i]!;
      const spec = EXPECTED_BANDS[i]!;
      expect(sections[exploreIdx + 1 + i]).toBe(band);
      expect(band.id).toBe(spec.sectionId);
      expect(band.classList.contains(spec.surface), spec.slug).toBe(true);
      expect(band.classList.contains("hq-band--flip"), spec.slug).toBe(spec.flip);
    }

    const lastBandIdx = sections.indexOf(bands.at(-1)!);
    expect(homeQuest.classList.contains("section--lit")).toBe(true);
    expect(sections.indexOf(homeQuest)).toBe(lastBandIdx + 1);
    expect(sections.indexOf(ask)).toBeGreaterThan(lastBandIdx);
    expect(sections.indexOf(keepers)).toBeGreaterThan(sections.indexOf(ask));
  });

  it("reuses CharacterNpcStage with valid lazy assets, props, disclosures, and unique DOM IDs", () => {
    const allIds = [...home.querySelectorAll("[id]")].map((el) => el.id);
    expect(allIds.filter((id, i) => allIds.indexOf(id) !== i)).toEqual([]);

    for (const spec of EXPECTED_BANDS) {
      const band = main.querySelector<HTMLElement>(`section[data-home-quest-band="${spec.questId}"]`)!;
      expect(band.dataset.questState).toBe("pending");
      expect(text(band.querySelector(`[data-home-quest-status="${spec.questId}"]`))).toBe("Pending");

      const npc = band.querySelector<HTMLElement>(
        `[data-character-npc="${spec.slug}"][data-npc-instance="${spec.instanceId}"]`,
      );
      expect(npc, spec.slug).not.toBeNull();
      const actor = npc?.querySelector<HTMLAnchorElement>("[data-npc-open]");
      expect(actor?.dataset.npcModel, spec.slug).toBe(spec.modelUrl);
      expect(actor?.dataset.npcProp, spec.slug).toBe(spec.prop);
      expect(existsSync(path.join(DIST_DIR, spec.modelUrl.replace(/^\//, ""))), spec.modelUrl).toBe(true);

      const img = npc?.querySelector<HTMLImageElement>("img.npc-stage__fallback--medallion");
      expect(img, spec.slug).not.toBeNull();
      expect(img?.getAttribute("src"), spec.slug).toBe(spec.posterSrc);
      expect(img?.getAttribute("loading"), spec.slug).toBe("lazy");
      expect(img?.getAttribute("fetchpriority"), spec.slug).not.toBe("high");
      expect(existsSync(path.join(DIST_DIR, spec.posterSrc.replace(/^\//, ""))), spec.posterSrc).toBe(true);

      expect(text(band.querySelector("[data-disclosure]"))).toContain(`${spec.disclosureName} is a Hero Agent powered by AI.`);
      expect(band.querySelector(".btn--stone"), spec.slug).toBeNull();

      const btn = band.querySelector<HTMLButtonElement>(`[data-home-quest-complete="${spec.questId}"]`);
      expect(btn, spec.slug).not.toBeNull();
      expect(btn?.getAttribute("type")).toBe("button");
      expect(btn?.getAttribute("aria-pressed")).toBe("false");

      const primary = band.querySelector<HTMLAnchorElement>(`.hq-band__actions a.btn--gold[href="${spec.primaryHref}"]`);
      expect(primary, spec.primaryHref).not.toBeNull();
      if (spec.external) {
        expect(primary?.getAttribute("target")).toBe("_blank");
        expect(primary?.getAttribute("rel")).toContain("noopener");
        expect(primary?.getAttribute("rel")).toContain("noreferrer");
      }
      expect(band.querySelector(`a[href="${spec.secondaryHref}"]`), spec.secondaryHref).not.toBeNull();
    }

    const resourzeusLink = main.querySelector('section#resources-quest a[href="/ecosystem-canvas/"]');
    expect(text(resourzeusLink)).toContain("Resources");
    expect(text(resourzeusLink)).not.toMatch(/Canvas|Map Room/i);
  });

  it("keeps HomeQuestBand light-only, script-safe, and axe-clean", async () => {
    const src = readSource("src/components/home/sections/HomeQuestBand.astro");
    expect(src).not.toContain("prefers-color-scheme: dark");
    expect(src).not.toContain('[data-theme="dark"]');
    expect(src.toUpperCase()).not.toContain("#000A33");
    expect(src).not.toContain("is:inline");

    for (const band of bands) {
      expect(band.outerHTML).not.toMatch(/\son[a-z]+=/i);
    }

    const results = await axe.run(bands, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
