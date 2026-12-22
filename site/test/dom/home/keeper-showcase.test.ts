import { readFileSync } from "node:fs";
import path from "node:path";

import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { SITE_DIR, readDist } from "../pages";

const home = new DOMParser().parseFromString(readDist("index.html"), "text/html");
const founders = new DOMParser().parseFromString(readDist("founders/index.html"), "text/html");
const keepersBand = home.querySelector<HTMLElement>("section.keepers")!;
const readSource = (rel: string) => readFileSync(path.join(SITE_DIR, rel), "utf8");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

const EXPECTED_SCENES: Partial<Record<string, string>> = {
  // keeper-communitas.riv awaits rive login (Colorado-Startups/brand#300).
  resourcus: "keeper-resourcus",
  publicus: "keeper-publicus",
};

describe("Animated Rive keeper showcase on home", () => {
  it("renders all 3 keeper cards with static Guildalf fallback pending brand#300, lazy Rive overlays on Resourcus/Publicus, and AI agent disclosures", () => {
    expect(keepersBand).not.toBeNull();
    const cards = [...keepersBand.querySelectorAll<HTMLElement>("[data-keeper-card]")];
    expect(cards.map((c) => c.dataset.keeperCard)).toEqual(["communitas", "resourcus", "publicus"]);

    for (const card of cards) {
      const id = card.dataset.keeperCard!;
      const rive = card.querySelector<HTMLElement>("[data-rive-canvas]");
      const expectedScene = EXPECTED_SCENES[id];
      if (expectedScene) {
        expect(rive, id).not.toBeNull();
        expect(rive?.dataset.riveScene, id).toBe(expectedScene);
        expect(rive?.classList.contains("rive-canvas--overlay"), id).toBe(true);
        expect(rive?.getAttribute("aria-hidden"), id).toBe("true");
        expect(rive?.querySelector("img"), `${id} overlay omits duplicate poster`).toBeNull();
      } else {
        expect(rive, `${id} skips stale Rive overlay pending brand#300`).toBeNull();
      }

      const portrait = card.querySelector<HTMLElement>(`[data-portrait="${id}"].portrait--small`);
      expect(portrait, id).not.toBeNull();
      const img = portrait?.querySelector("img");
      expect(img?.getAttribute("alt"), id).toContain("AI agent");
      expect(img?.getAttribute("loading"), id).toBe("lazy");
      expect(text(card.querySelector(".keeper-card__badge")), id).toBe("AI agent");
      const greetBtn = card.querySelector<HTMLButtonElement>(`[data-keeper-greet="${id}"]`);
      expect(greetBtn, id).not.toBeNull();
      expect(greetBtn?.hidden, `${id} greet hidden until JS runs`).toBe(true);
    }

    expect(text(keepersBand.querySelector(".keeper-strip__disclosure"))).toContain("are AI agents.");
    const links = [...keepersBand.querySelectorAll("[data-keeper-strip] a")].map((a) => a.getAttribute("href"));
    expect(links).toEqual(["/team/", "/agents/", "/colympus/", "/contribute/"]);
  });

  it("renders Guildalf's interactive 3D quest giver with lazy poster fallback on /founders/", () => {
    const banner = founders.querySelector<HTMLElement>('[data-colympus-quest="founders"]')!;
    expect(banner).not.toBeNull();
    const stage = banner.querySelector<HTMLElement>('[data-quest-open][data-quest-model="/art/quests/guildalf.glb"]');
    expect(stage).not.toBeNull();
    expect(stage?.querySelector("canvas.quest-stage__canvas")?.getAttribute("aria-hidden")).toBe("true");

    const img = banner.querySelector("img.quest-stage__poster");
    expect(img?.getAttribute("width")).toBe("112");
    expect(img?.getAttribute("height")).toBe("112");
    expect(img?.getAttribute("loading")).toBe("lazy");
    expect(img?.getAttribute("alt")).toContain("AI agent");
  });

  it("keeps KeeperStrip and Keepers light-only, script-safe, reduced-motion-safe, and axe-clean", async () => {
    for (const file of ["src/components/home/KeeperStrip.astro", "src/components/home/sections/Keepers.astro"]) {
      const src = readSource(file);
      expect(src, file).not.toContain("prefers-color-scheme: dark");
      expect(src, file).not.toContain('[data-theme="dark"]');
      expect(src.toUpperCase(), file).not.toContain("#000A33");
      expect(src, file).not.toContain("is:inline");
    }
    const stripSrc = readSource("src/components/home/KeeperStrip.astro");
    expect(stripSrc).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*\.keeper-card__greet\s*\{\s*display:\s*none;/);

    for (const s of keepersBand.querySelectorAll("script")) expect(s.getAttribute("src"), "inline script").toBeTruthy();
    expect(keepersBand.outerHTML).not.toMatch(/\son[a-z]+=/i);
    const results = await axe.run(keepersBand, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
