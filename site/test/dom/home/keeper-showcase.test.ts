import { readFileSync } from "node:fs";
import path from "node:path";

import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { PROJECT_AGENTS, SITE_AGENTS } from "../../../src/lib/agents/agents";
import { SITE_DIR, readDist } from "../pages";

const UNIQUE_HERO_AGENTS = new Set([...SITE_AGENTS, ...PROJECT_AGENTS].map((a) => a.name)).size;

const home = new DOMParser().parseFromString(readDist("index.html"), "text/html");
const founders = new DOMParser().parseFromString(readDist("founders/index.html"), "text/html");
const closingBand = home.querySelector<HTMLElement>("section.explore-team-agents")!;
const readSource = (rel: string) => readFileSync(path.join(SITE_DIR, rel), "utf8");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("Closing Team & Hero Agents 2-box Explore row on home", () => {
  it("replaces KeeperStrip portraits/Rive canvases with Meet the Team and Meet the Hero Agents tiles", () => {
    expect(home.querySelector("section.keepers")).toBeNull();
    expect(home.querySelector("[data-keeper-strip]")).toBeNull();
    expect(home.querySelectorAll("main [data-rive-canvas]")).toHaveLength(0);
    expect(closingBand).not.toBeNull();
    expect(home.querySelector("main")!.lastElementChild).toBe(closingBand);

    const tiles = [...closingBand.querySelectorAll<HTMLAnchorElement>("a.explore")];
    expect(tiles).toHaveLength(2);

    const teamTile = tiles[0]!;
    expect(teamTile.getAttribute("href")).toBe("/team/");
    expect(text(teamTile.querySelector(".explore__label"))).toBe("Meet the Team");
    expect(teamTile.querySelector(".explore__count")).toBeNull();
    expect(text(teamTile.querySelector(".explore__detail"))).toBe(
      "The people who run Colorado Startups and open community seats.",
    );

    const agentsTile = tiles[1]!;
    expect(agentsTile.getAttribute("href")).toBe("/agents/");
    expect(text(agentsTile.querySelector(".explore__label"))).toBe("Meet the Hero Agents");
    expect(text(agentsTile.querySelector(".explore__count"))).toBe(String(UNIQUE_HERO_AGENTS));
    expect(text(agentsTile.querySelector(".explore__detail"))).toBe(
      "Every Hero Agent on this site and in your own AI tool.",
    );

    expect(closingBand.querySelectorAll("img")).toHaveLength(0);
    expect(closingBand.querySelectorAll("[data-disclosure]")).toHaveLength(0);
    expect(text(closingBand)).not.toContain("powered by AI");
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

    for (const s of closingBand.querySelectorAll("script")) expect(s.getAttribute("src"), "inline script").toBeTruthy();
    expect(closingBand.outerHTML).not.toMatch(/\son[a-z]+=/i);
    const results = await axe.run(closingBand, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
