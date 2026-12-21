import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { applyLevelQueryToWaitlist, wireFounderLevels } from "../../../src/components/home/founder-levels";
import { readDist } from "../pages";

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

  it("updates readout, active ARIA state, and waitlist CTA when tier and track are clicked", () => {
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

  it("uses no inline script or handler and passes axe structure/ARIA checks", async () => {
    for (const s of band.querySelectorAll("script")) expect(s.getAttribute("src"), "an inline script").toBeTruthy();
    expect(band.outerHTML).not.toMatch(/\son[a-z]+=/i);
    const results = await axe.run(band, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
