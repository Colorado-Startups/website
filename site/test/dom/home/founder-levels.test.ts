import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

import axe from "axe-core";
import { describe, expect, it } from "vitest";

import {
  TIER_ASCENT,
  TIER_ORDER,
  applyLevelQueryToWaitlist,
  normalizeTrack,
  wireFounderLevels,
} from "../../../src/components/home/founder-levels";
import { DIST_DIR, SITE_DIR, readDist } from "../pages";

const REPO_DIR = path.resolve(SITE_DIR, "..");
const lock = JSON.parse(readFileSync(path.join(REPO_DIR, "brand.lock.json"), "utf8")) as { files: Record<string, string> };
const sizes = JSON.parse(readFileSync(path.join(SITE_DIR, "public/art/brand/sizes.json"), "utf8")) as Record<string, unknown>;

const home = new DOMParser().parseFromString(readDist("index.html"), "text/html");
const foundersDoc = () => new DOMParser().parseFromString(readDist("founders/index.html"), "text/html");
const founders = foundersDoc();
const band = founders.querySelector<HTMLElement>('section[aria-labelledby="founder-levels"]')!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

const local = (from: string, spec: string) =>
  spec.startsWith("/") ? path.join(DIST_DIR, spec.replace(/^\//, "")) : path.resolve(path.dirname(from), spec);
const STATIC_IMPORT = /\b(?:import|export)\s*(?:[^"'()]*?\bfrom\s*)?["']((?:\.{1,2}\/|\/)[^"']+\.m?js)["']/g;
const DYNAMIC_IMPORT = /\bimport\(\s*[`"']((?:\.{1,2}\/|\/)[^`"']+\.m?js)[`"']\s*\)/g;

function jsOf(page: Document): { upFront: Set<string>; lazy: Set<string> } {
  const upFront = new Set<string>();
  const lazy = new Set<string>();
  const queue: string[] = [];
  for (const s of page.querySelectorAll("script")) {
    const src = s.getAttribute("src");
    if (src?.startsWith("/")) queue.push(path.join(DIST_DIR, src.replace(/^\//, "")));
    else if (!src) for (const m of (s.textContent ?? "").matchAll(STATIC_IMPORT)) queue.push(local(path.join(DIST_DIR, "x.js"), m[1]!));
  }
  while (queue.length) {
    const file = queue.pop()!;
    if (upFront.has(file) || !existsSync(file)) continue;
    upFront.add(file);
    const source = readFileSync(file, "utf8");
    for (const m of source.matchAll(STATIC_IMPORT)) queue.push(local(file, m[1]!));
    for (const m of source.matchAll(DYNAMIC_IMPORT)) lazy.add(local(file, m[1]!));
  }
  for (const f of upFront) lazy.delete(f);
  return { upFront, lazy };
}
const gz = (files: Iterable<string>) => [...files].filter(existsSync).reduce((n, f) => n + gzipSync(readFileSync(f)).length, 0);

describe("Your founder level band moved off home to /founders/", () => {
  it("is not mounted on /", () => {
    expect(home.querySelector('section[aria-labelledby="founder-levels"]')).toBeNull();
  });

  it("renders Level 0 to Level 5 tiers, dual progression tracks, and tier-only privacy note on /founders/", () => {
    expect(band).not.toBeNull();
    const tiers = [...band.querySelectorAll<HTMLButtonElement>("[data-tier]")];
    expect(tiers.map((b) => b.dataset.tier)).toEqual(["L0", "L1", "L2", "L3", "L4", "L5"]);
    expect(tiers.map((b) => text(b))).toEqual([
      "Level 0 Trailhead",
      "Level 1 Foothills",
      "Level 2 Basecamp",
      "Level 3 Timberline",
      "Level 4 Alpine",
      "Level 5 14er",
    ]);
    const tracks = [...band.querySelectorAll<HTMLButtonElement>("[data-level-track]")];
    expect(tracks.map((b) => b.dataset.levelTrack)).toEqual(["revenue", "capital"]);
    expect(text(band)).toContain("no private $$ shown");
    const cta = band.querySelector<HTMLAnchorElement>("[data-level-cta]");
    expect(cta?.getAttribute("href")).toBe("/founders/?level=L0&track=revenue#waitlist");
    expect(text(cta)).toBe("Apply for the Guild");
    expect(band.querySelector('a[href="https://guild.coloradostartups.org"]')).not.toBeNull();
  });

  it("renders the lazy sunlit 14er mountain ascent stage and crest medallion", () => {
    const stage = band.querySelector<HTMLElement>("[data-ascent-stage]");
    expect(stage).not.toBeNull();
    expect(stage?.dataset.activeTier).toBe("L0");
    expect(stage?.dataset.activeTrack).toBe("revenue");
    expect(stage?.getAttribute("aria-hidden")).toBe("true");

    const bgRive = band.querySelector<HTMLElement>('[data-ascent-rive] [data-rive-canvas][data-rive-scene="hero-golden"]');
    const crestWrap = band.querySelector<HTMLElement>("[data-ascent-crest]");
    const crestImg = band.querySelector<HTMLImageElement>("[data-ascent-crest-img]");
    expect(bgRive).not.toBeNull();
    expect(crestWrap?.dataset.crestTier).toBe("L0");
    expect(crestImg?.getAttribute("src")).toBe(TIER_ASCENT.L0.crest);

    for (const tier of TIER_ORDER) {
      const crestPath = TIER_ASCENT[tier].crest;
      const slug = path.basename(crestPath, ".svg");
      const btnImg = band.querySelector<HTMLImageElement>(`[data-tier="${tier}"] img`);
      expect(btnImg?.getAttribute("src"), `${tier} button badge`).toBe(crestPath);
      expect(existsSync(path.join(SITE_DIR, "public", crestPath)), crestPath).toBe(true);
      expect(lock.files[`dist/crests/ascent/${slug}.svg`], `${slug}.svg locked`).toMatch(/^[0-9a-f]{64}$/);
      expect(Object.hasOwn(sizes, slug), `${slug} excluded from sizes.json`).toBe(false);
    }

    for (const img of band.querySelectorAll("img")) {
      expect(img.getAttribute("loading")).toBe("lazy");
      expect(img.getAttribute("fetchpriority")).not.toBe("high");
    }
    const waypoints = [...band.querySelectorAll("[data-waypoint]")];
    expect(waypoints.map((wp) => wp.getAttribute("data-waypoint"))).toEqual(["L0", "L1", "L2", "L3", "L4", "L5"]);
    expect(waypoints.map((wp) => text(wp.querySelector(".ascent__wp-code")))).toEqual([
      "Level 0",
      "Level 1",
      "Level 2",
      "Level 3",
      "Level 4",
      "Level 5",
    ]);
    expect(waypoints[0]?.getAttribute("data-state")).toBe("active");
    expect(waypoints[1]?.getAttribute("data-state")).toBe("ahead");
  });

  it("updates readout, ascent stage, beacon, active ARIA state, and waitlist CTA when tier and track are clicked", () => {
    const clone = foundersDoc().querySelector<HTMLElement>('section[aria-labelledby="founder-levels"]')!;
    wireFounderLevels(clone);
    clone.querySelector<HTMLButtonElement>('[data-tier="L3"]')!.click();
    clone.querySelector<HTMLButtonElement>('[data-level-track="capital"]')!.click();
    expect(text(clone.querySelector("[data-level-title]"))).toBe("Level 3 Timberline (Capital-Led Crest)");
    expect(clone.querySelector('[data-tier="L3"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(clone.querySelector('[data-tier="L0"]')?.getAttribute("aria-pressed")).toBe("false");
    expect(clone.querySelector('[data-level-track="capital"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(clone.querySelector<HTMLAnchorElement>("[data-level-cta]")?.getAttribute("href")).toBe(
      "/founders/?level=L3&track=capital#waitlist",
    );

    const stage = clone.querySelector<HTMLElement>("[data-ascent-stage]")!;
    expect(stage.dataset.activeTier).toBe("L3");
    expect(stage.dataset.activeTrack).toBe("capital");
    expect(stage.style.getPropertyValue("--ascent-progress")).toBe(String(TIER_ASCENT.L3.progress));
    expect(clone.querySelector("[data-ascent-beacon]")?.getAttribute("transform")).toBe(
      `translate(${TIER_ASCENT.L3.x} ${TIER_ASCENT.L3.y})`,
    );
    expect(text(clone.querySelector("[data-ascent-elevation]"))).toBe(TIER_ASCENT.L3.elevation);
    expect(clone.querySelector('[data-waypoint="L0"]')?.getAttribute("data-state")).toBe("reached");
    expect(clone.querySelector('[data-waypoint="L2"]')?.getAttribute("data-state")).toBe("reached");
    expect(clone.querySelector('[data-waypoint="L3"]')?.getAttribute("data-state")).toBe("active");
    expect(clone.querySelector('[data-waypoint="L4"]')?.getAttribute("data-state")).toBe("ahead");
    expect(clone.querySelector<HTMLElement>("[data-ascent-crest]")?.dataset.crestTier).toBe("L3");
    expect(clone.querySelector<HTMLImageElement>("[data-ascent-crest-img]")?.getAttribute("src")).toBe(TIER_ASCENT.L3.crest);

    clone.querySelector<HTMLButtonElement>('[data-tier="L5"]')!.click();
    expect(clone.querySelector<HTMLElement>("[data-ascent-crest]")?.dataset.crestTier).toBe("L5");
    expect(clone.querySelector<HTMLImageElement>("[data-ascent-crest-img]")?.getAttribute("src")).toBe(TIER_ASCENT.L5.crest);
  });

  it("applies ?level= and ?track= on /founders/ to preview banner and waitlist stage without overriding existing draft", () => {
    const doc = foundersDoc();
    const form = doc.querySelector<HTMLFormElement>("[data-waitlist-form]")!;
    const applied = applyLevelQueryToWaitlist(form, doc, "?level=L3&track=capital");
    expect(applied).toBe("growth");
    expect(form.querySelector<HTMLSelectElement>('select[name="stage"]')!.value).toBe("growth");
    const banner = doc.querySelector<HTMLElement>("[data-crest-preview]")!;
    expect(banner.hidden).toBe(false);
    expect(text(banner)).toContain("Level 3 Timberline (Capital-Led Crest)");

    // Canonical guildalf track param (capital_led) maps cleanly to capital.
    const doc2 = foundersDoc();
    const form2 = doc2.querySelector<HTMLFormElement>("[data-waitlist-form]")!;
    const applied2 = applyLevelQueryToWaitlist(form2, doc2, "?level=L3&track=capital_led");
    expect(applied2).toBe("growth");
    expect(text(doc2.querySelector<HTMLElement>("[data-crest-preview]")!)).toContain("Level 3 Timberline (Capital-Led Crest)");

    // Invalid ?level= returns null and leaves the preview banner hidden.
    const doc3 = foundersDoc();
    const form3 = doc3.querySelector<HTMLFormElement>("[data-waitlist-form]")!;
    expect(applyLevelQueryToWaitlist(form3, doc3, "?level=L9&track=capital")).toBeNull();
    expect(doc3.querySelector<HTMLElement>("[data-crest-preview]")!.hidden).toBe(true);
  });

  it("normalizes short and canonical track names and initializes FounderLevels + Enter Guild CTA from query", () => {
    expect(normalizeTrack("capital")).toBe("capital");
    expect(normalizeTrack("capital_led")).toBe("capital");
    expect(normalizeTrack("capital-led")).toBe("capital");
    expect(normalizeTrack("CAPITAL_LED")).toBe("capital");
    expect(normalizeTrack("revenue")).toBe("revenue");
    expect(normalizeTrack("revenue_led")).toBe("revenue");
    expect(normalizeTrack("revenue-led")).toBe("revenue");
    expect(normalizeTrack("exploring")).toBe("revenue");
    expect(normalizeTrack(null)).toBe("revenue");

    const clone = foundersDoc().querySelector<HTMLElement>('section[aria-labelledby="founder-levels"]')!;
    wireFounderLevels(clone, "?level=L3&track=capital_led");
    expect(text(clone.querySelector("[data-level-title]"))).toBe("Level 3 Timberline (Capital-Led Crest)");
    expect(clone.querySelector<HTMLAnchorElement>("[data-level-cta]")?.getAttribute("href")).toBe(
      "/founders/?level=L3&track=capital#waitlist",
    );
    expect(clone.querySelector<HTMLAnchorElement>("[data-guild-cta]")?.getAttribute("href")).toBe(
      "https://guild.coloradostartups.org/?level=L3&track=capital",
    );

    clone.querySelector<HTMLButtonElement>('[data-tier="L4"]')!.click();
    clone.querySelector<HTMLButtonElement>('[data-level-track="revenue"]')!.click();
    expect(clone.querySelector<HTMLAnchorElement>("[data-guild-cta]")?.getAttribute("href")).toBe(
      "https://guild.coloradostartups.org/?level=L4&track=revenue",
    );
  });

  it("uses no inline script or handler, stays light-only, and passes axe structure/ARIA checks", async () => {
    for (const s of band.querySelectorAll("script")) expect(s.getAttribute("src"), "an inline script").toBeTruthy();
    expect(band.outerHTML).not.toMatch(/\son[a-z]+=/i);
    const src = readFileSync(path.join(SITE_DIR, "src/components/home/sections/FounderLevels.astro"), "utf8");
    expect(src).not.toContain("prefers-color-scheme: dark");
    expect(src).not.toContain('[data-theme="dark"]');
    expect(src.toUpperCase()).not.toContain("#000A33");
    expect(src).not.toMatch(/ascent-pulse[^;]*infinite/);
    expect(src).not.toContain("min-height: 168px");
    const results = await axe.run(band, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  it("mounts full-size 3D Guildalf signup quest with AI disclosure, <= 75 KB up-front JS, and no static three import", async () => {
    const npc = founders.querySelector<HTMLElement>('[data-character-npc="guildalf"]');
    expect(npc).not.toBeNull();
    expect(npc?.dataset.npcInstance).toBe("founders-guildalf");
    expect(founders.getElementById("npc-quest-dialog-founders-guildalf")).not.toBeNull();
    const actor = npc?.querySelector<HTMLAnchorElement>("[data-npc-open]");
    expect(actor?.dataset.npcModel).toBe("/art/quests/guildalf.glb");
    expect(actor?.dataset.npcProp).toBe("staff");
    expect(text(npc)).toContain("Guildalf is a Hero Agent.");
    const questSection = npc!.closest("section")!;
    const visibleDisclosure = [...questSection.querySelectorAll("[data-disclosure]")].find((el) => !el.closest("dialog, [hidden]"));
    expect(text(visibleDisclosure)).toBe("Guildalf is a Hero Agent.");

    const { upFront, lazy } = jsOf(founders);
    const upFrontBytes = gz(upFront);
    const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
    console.info(`founders/index.html: up front ${kb(upFrontBytes)} gzipped, on demand ${kb(gz(lazy))} gzipped`);
    expect(upFrontBytes).toBeLessThanOrEqual(75 * 1024);
    for (const file of upFront) {
      expect(path.basename(file), `static three chunk in up-front JS: ${file}`).not.toMatch(/three/i);
      const source = readFileSync(file, "utf8");
      expect(source, `static import of three in ${file}`).not.toMatch(/\bfrom\s*["']three(?:\/|["'])/);
    }

    const results = await axe.run(questSection, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
