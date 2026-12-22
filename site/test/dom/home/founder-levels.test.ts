import { readFileSync } from "node:fs";
import path from "node:path";

import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { TIER_ASCENT, applyLevelQueryToWaitlist, wireFounderLevels } from "../../../src/components/home/founder-levels";
import { SITE_DIR, readDist } from "../pages";

const home = new DOMParser().parseFromString(readDist("index.html"), "text/html");
const foundersDoc = () => new DOMParser().parseFromString(readDist("founders/index.html"), "text/html");
const band = home.querySelector<HTMLElement>('section[aria-labelledby="founder-levels"]')!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("Your founder level band on home", () => {
  it("renders L0-L5 tiers, dual progression tracks, and tier-only privacy note", () => {
    expect(band).not.toBeNull();
    const tiers = [...band.querySelectorAll<HTMLButtonElement>("[data-tier]")];
    expect(tiers.map((b) => b.dataset.tier)).toEqual(["L0", "L1", "L2", "L3", "L4", "L5"]);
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
    const crestRive = band.querySelector<HTMLElement>('[data-ascent-crest] [data-rive-canvas][data-rive-scene="crest-master"]');
    expect(bgRive).not.toBeNull();
    expect(crestRive).not.toBeNull();

    for (const img of band.querySelectorAll("img")) {
      expect(img.getAttribute("loading")).toBe("lazy");
      expect(img.getAttribute("fetchpriority")).not.toBe("high");
    }
    const waypoints = [...band.querySelectorAll("[data-waypoint]")];
    expect(waypoints.map((wp) => wp.getAttribute("data-waypoint"))).toEqual(["L0", "L1", "L2", "L3", "L4", "L5"]);
    expect(waypoints[0]?.getAttribute("data-state")).toBe("active");
    expect(waypoints[1]?.getAttribute("data-state")).toBe("ahead");
  });

  it("updates readout, ascent stage, beacon, active ARIA state, and waitlist CTA when tier and track are clicked", () => {
    const clone = new DOMParser().parseFromString(readDist("index.html"), "text/html").querySelector<HTMLElement>(
      'section[aria-labelledby="founder-levels"]',
    )!;
    wireFounderLevels(clone);
    clone.querySelector<HTMLButtonElement>('[data-tier="L3"]')!.click();
    clone.querySelector<HTMLButtonElement>('[data-level-track="capital"]')!.click();
    expect(text(clone.querySelector("[data-level-title]"))).toBe("L3 Timberline (Capital-Led Crest)");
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
  });

  it("applies ?level= and ?track= on /founders/ to preview banner and waitlist stage without overriding existing draft", () => {
    const doc = foundersDoc();
    const form = doc.querySelector<HTMLFormElement>("[data-waitlist-form]")!;
    const applied = applyLevelQueryToWaitlist(form, doc, "?level=L3&track=capital");
    expect(applied).toBe("growth");
    expect(form.querySelector<HTMLSelectElement>('select[name="stage"]')!.value).toBe("growth");
    const banner = doc.querySelector<HTMLElement>("[data-crest-preview]")!;
    expect(banner.hidden).toBe(false);
    expect(text(banner)).toContain("L3 Timberline (Capital-Led Crest)");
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
});
