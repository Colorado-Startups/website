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
    external: false,
    disclosureName: "Perkules",
  },
  {
    questId: "connect_mcp",
    sectionId: "mcp-quest",
    slug: "webseidon",
    instanceId: "home-mcp",
    modelUrl: "/art/quests/webseidon.glb",
    posterSrc: "/art/avatars/webseidon-256.webp",
    prop: "trident",
    surface: "section--lit",
    flip: true,
    primaryHref: "/connect/",
    external: false,
    disclosureName: "Webseidon",
  },
] as const;

describe("Homepage Quest Bands: Resourzeus, Perkules (Perks & Programs), Calendriel, Linken & Webseidon MCP", () => {
  const sections = [...main.children].filter((el) => el.matches("section"));
  const explore = main.querySelector<HTMLElement>("section:has(> .wrap > ul.explore-grid)")!;
  const ask = main.querySelector<HTMLElement>("section[aria-labelledby='ask']")!;
  const exploreBottom = main.querySelector<HTMLElement>("section.explore-team-agents[data-explore-team-agents]")!;
  const bands = [...main.querySelectorAll<HTMLElement>("section[data-home-quest-band]")];

  it("renders all 6 bands in order with Perkules spaced apart, alternating surfaces, and no ColympusQuestBanner", () => {
    expect(bands).toHaveLength(6);
    expect(bands.map((b) => b.dataset.homeQuestBand)).toEqual(EXPECTED_BANDS.map((e) => e.questId));
    expect(main.querySelectorAll("[data-colympus-quest]")).toHaveLength(0);
    expect(main.querySelector(".home-quest")).toBeNull();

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

    expect(sections[exploreIdx + 7]).toBe(ask);
    expect(sections.indexOf(exploreBottom)).toBeGreaterThan(sections.indexOf(ask));
  });

  it("uses unique DOM and SVG IDs across home-hero (Gameia), home-colympus (Gameia), and home-mcp (Webseidon)", () => {
    const heroNpc = main.querySelector('[data-character-npc="gameia"][data-npc-instance="home-hero"]');
    const colympusNpc = main.querySelector('[data-character-npc="gameia"][data-npc-instance="home-colympus"]');
    const mcpNpc = main.querySelector('[data-character-npc="webseidon"][data-npc-instance="home-mcp"]');
    expect(heroNpc).not.toBeNull();
    expect(colympusNpc).not.toBeNull();
    expect(mcpNpc).not.toBeNull();

    for (const prefix of ["npc-quest-dialog", "npc-quest-title", "npc-mark-grad"]) {
      const heroEl = home.getElementById(`${prefix}-home-hero`);
      const colympusEl = home.getElementById(`${prefix}-home-colympus`);
      const mcpEl = home.getElementById(`${prefix}-home-mcp`);
      expect(heroEl, `${prefix}-home-hero`).not.toBeNull();
      expect(colympusEl, `${prefix}-home-colympus`).not.toBeNull();
      expect(mcpEl, `${prefix}-home-mcp`).not.toBeNull();
      expect(new Set([heroEl, colympusEl, mcpEl]).size).toBe(3);
    }

    const allIds = [...home.querySelectorAll("[id]")].map((el) => el.id);
    expect(allIds.filter((id, i) => allIds.indexOf(id) !== i)).toEqual([]);
  });

  it("wires the Webseidon MCP quest band and Ask section to /mcp and /connect/", () => {
    const mcpBand = main.querySelector<HTMLElement>('section#mcp-quest[data-home-quest-band="connect_mcp"]')!;
    expect(text(mcpBand)).toContain("https://coloradostartups.org/mcp");
    expect(mcpBand.querySelector("code")?.textContent?.trim()).toBe("https://coloradostartups.org/mcp");

    const connectCta = mcpBand.querySelector<HTMLAnchorElement>('.hq-band__actions a.btn--gold[href="/connect/"]')!;
    expect(connectCta.getAttribute("data-home-quest-cta")).toBe("connect_mcp");
    expect(connectCta.getAttribute("data-track")).toBe("connect_click");
    expect(connectCta.getAttribute("data-track-where")).toBe("home-mcp");
    expect(connectCta.getAttribute("data-track-target")).toBe("connect-page");

    expect(ask.id).toBe("quest-givers");
    expect(ask.hasAttribute("data-home-quest-givers")).toBe(true);
    expect(ask.querySelector("#home-q")).not.toBeNull();
  });

  it("renders visual WHAT/WHY brief cards and strictly one primary CTA with zero extra links or buttons per band", () => {
    for (const spec of EXPECTED_BANDS) {
      const band = main.querySelector<HTMLElement>(`section[data-home-quest-band="${spec.questId}"]`)!;
      const body = band.querySelector<HTMLElement>(".hq-band__body")!;
      expect(body, spec.questId).not.toBeNull();

      const brief = body.querySelector<HTMLElement>(".hq-band__brief");
      expect(brief, spec.questId).not.toBeNull();
      const whatCard = brief!.querySelector<HTMLElement>(".hq-brief-card--what");
      const whyCard = brief!.querySelector<HTMLElement>(".hq-brief-card--why");
      expect(whatCard, `${spec.questId} what card`).not.toBeNull();
      expect(whyCard, `${spec.questId} why card`).not.toBeNull();

      expect(text(whatCard!.querySelector(".hq-brief-card__label"))).toBe("The Quest");
      expect(text(whyCard!.querySelector(".hq-brief-card__label"))).toBe("Your Benefit");

      expect(whatCard!.querySelector('svg[aria-hidden="true"]'), `${spec.questId} what svg`).not.toBeNull();
      expect(whyCard!.querySelector('svg[aria-hidden="true"]'), `${spec.questId} why svg`).not.toBeNull();
      expect(text(whatCard!.querySelector(".hq-brief-card__stat")).length, `${spec.questId} stat`).toBeGreaterThan(0);
      expect(text(whyCard!.querySelector(".hq-brief-card__reward")).length, `${spec.questId} reward`).toBeGreaterThan(0);

      // Strict single-CTA discipline inside .hq-band__body.
      const bodyLinks = [...body.querySelectorAll<HTMLAnchorElement>("a[href]")];
      expect(bodyLinks, `${spec.questId} body links`).toHaveLength(1);
      expect(bodyLinks[0]!.classList.contains("btn--gold"), `${spec.questId} gold btn`).toBe(true);
      expect(bodyLinks[0]!.getAttribute("data-home-quest-cta"), `${spec.questId} cta attr`).toBe(spec.questId);
      expect(bodyLinks[0]!.getAttribute("href"), `${spec.questId} cta href`).toBe(spec.primaryHref);
      expect(body.querySelectorAll("button"), `${spec.questId} body buttons`).toHaveLength(0);
    }
  });

  it("reuses CharacterNpcStage with valid lazy assets, props, disclosures, and unique DOM IDs", () => {
    const allIds = [...home.querySelectorAll("[id]")].map((el) => el.id);
    expect(allIds.filter((id, i) => allIds.indexOf(id) !== i)).toEqual([]);

    for (const spec of EXPECTED_BANDS) {
      const band = main.querySelector<HTMLElement>(`section[data-home-quest-band="${spec.questId}"]`)!;
      expect(band.dataset.questState).toBe("pending");
      expect(band.querySelector(`[data-home-quest-start="${spec.questId}"]`)).toBeNull();
      const statusBadge = band.querySelector<HTMLElement>(`[data-home-quest-status="${spec.questId}"]`);
      expect(statusBadge?.tagName, spec.questId).toBe("SPAN");
      expect(statusBadge?.hidden, spec.questId).toBe(true);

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

      expect(band.querySelectorAll("[data-disclosure]"), spec.slug).toHaveLength(0);
      expect(text(band.querySelector(".npc-parchment__giver")), spec.slug).toBe(`${spec.disclosureName} · Hero Agent`);
      expect(text(band), spec.slug).not.toContain("powered by AI");
      expect(band.querySelector(".btn--stone"), spec.slug).toBeNull();

      const primary = band.querySelector<HTMLAnchorElement>(
        `.hq-band__actions a.btn--gold[data-home-quest-cta="${spec.questId}"][href="${spec.primaryHref}"]`,
      );
      expect(primary, spec.primaryHref).not.toBeNull();
      if (spec.external) {
        expect(primary?.getAttribute("target")).toBe("_blank");
        expect(primary?.getAttribute("rel")).toContain("noopener");
        expect(primary?.getAttribute("rel")).toContain("noreferrer");
      }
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

    const results = await axe.run([...bands, ask], {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
