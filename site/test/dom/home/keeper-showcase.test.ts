import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { PROJECT_AGENTS, SITE_AGENTS } from "../../../src/lib/agents/agents";
import { SITE_DIR, readDist } from "../pages";

const home = new DOMParser().parseFromString(readDist("index.html"), "text/html");
const founders = new DOMParser().parseFromString(readDist("founders/index.html"), "text/html");
const main = home.querySelector("main")!;
const exploreBottom = main.querySelector<HTMLElement>("section.explore-team-agents[data-explore-team-agents]")!;
const readSource = (rel: string) => readFileSync(path.join(SITE_DIR, rel), "utf8");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("Closing 2-box Explore row on home (HQ2)", () => {
  it("renders Meet the Team (no count) and Meet the Hero Agents (live count) last on /", () => {
    expect(exploreBottom).not.toBeNull();
    expect(main.lastElementChild).toBe(exploreBottom);

    const tiles = [...exploreBottom.querySelectorAll<HTMLAnchorElement>("ul.explore-team-agents__grid a.explore.explore--detailed")];
    expect(tiles).toHaveLength(2);

    const [team, agents] = tiles;
    expect(team!.getAttribute("href")).toBe("/team/");
    expect(text(team!.querySelector(".explore__label"))).toBe("Meet the Team");
    expect(text(team!.querySelector(".explore__detail"))).toBe(
      "The people who run Colorado Startups and open community seats.",
    );
    expect(team!.querySelector(".explore__count")).toBeNull();
    expect(team!.querySelector("svg")).not.toBeNull();

    const expectedCount = SITE_AGENTS.length + PROJECT_AGENTS.length;
    expect(agents!.getAttribute("href")).toBe("/agents/");
    expect(text(agents!.querySelector(".explore__label"))).toBe("Meet the Hero Agents");
    expect(text(agents!.querySelector(".explore__detail"))).toBe(
      "Every Hero Agent on this site and in your own AI tool.",
    );
    expect(text(agents!.querySelector(".explore__count .count__text"))).toBe(String(expectedCount));
    expect(agents!.querySelector("svg")).not.toBeNull();
  });

  it("removes all circular Rive/portrait keeper cards and redundant disclaimers from /", () => {
    expect(home.querySelectorAll("main [data-rive-canvas]")).toHaveLength(0);
    expect(home.querySelectorAll("main [data-keeper-card]")).toHaveLength(0);
    expect(home.querySelectorAll("main [data-keeper-strip]")).toHaveLength(0);
    expect(exploreBottom.querySelectorAll("[data-disclosure]")).toHaveLength(0);
    expect(text(exploreBottom)).not.toContain("powered by AI");
    expect(text(exploreBottom)).not.toContain("People run the community");
  });

  it("deletes orphaned Ask.astro, Keepers.astro, and KeeperStrip.astro (website#513)", () => {
    for (const rel of [
      "src/components/home/sections/Ask.astro",
      "src/components/home/sections/Keepers.astro",
      "src/components/home/KeeperStrip.astro",
    ]) {
      expect(existsSync(path.join(SITE_DIR, rel)), rel).toBe(false);
    }
  });

  it("renders Guildalf's interactive 3D quest giver with lazy poster fallback on /founders/", () => {
    const npc = founders.querySelector<HTMLElement>('[data-character-npc="guildalf"][data-npc-instance="founders-guildalf"]')!;
    expect(npc).not.toBeNull();
    const stage = npc.querySelector<HTMLElement>('[data-npc-open][data-npc-model="/art/quests/guildalf.glb"]');
    expect(stage).not.toBeNull();
    expect(stage?.querySelector("canvas.npc-stage__canvas")?.getAttribute("aria-hidden")).toBe("true");

    const img = npc.querySelector("img.npc-stage__fallback");
    expect(img?.getAttribute("loading")).toBe("lazy");
    expect(img?.getAttribute("src")).toBe("/art/avatars/guildalf-256.webp");
    expect(text(founders.querySelector("[data-disclosure]"))).toContain("Hero Agent");
  });

  it("keeps ExploreTeamAgents and ExploreTile light-only, script-safe, and axe-clean", async () => {
    for (const file of [
      "src/components/home/sections/ExploreTeamAgents.astro",
      "src/components/home/ExploreTile.astro",
    ]) {
      const src = readSource(file);
      expect(src, file).not.toContain("prefers-color-scheme: dark");
      expect(src, file).not.toContain('[data-theme="dark"]');
      expect(src.toUpperCase(), file).not.toContain("#000A33");
      expect(src, file).not.toContain("is:inline");
    }

    for (const s of exploreBottom.querySelectorAll("script")) expect(s.getAttribute("src"), "inline script").toBeTruthy();
    expect(exploreBottom.outerHTML).not.toMatch(/\son[a-z]+=/i);
    const results = await axe.run(exploreBottom, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
