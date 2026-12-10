import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { readDist } from "../pages";

const home = new DOMParser().parseFromString(readDist("index.html"), "text/html");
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
    expect(text(cta)).toBe("Join level waitlist");
    expect(band.querySelector('a[href="/community/"]')).not.toBeNull();
  });

  it("uses no inline script or handler and passes axe structure/ARIA checks", async () => {
    for (const s of band.querySelectorAll("script")) expect(s.getAttribute("src"), "an inline script").toBeTruthy();
    expect(band.outerHTML).not.toMatch(/\son[a-z]+=/i);
    const results = await axe.run(band, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
