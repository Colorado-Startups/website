import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { COLYMPUS_TEAM_ROSTER, TEAMMATE_TRACKS } from "../../../src/lib/colympus/team-bios";
import { DIST_DIR, readDist } from "../pages";
import { axeViolations } from "./axe";

const STATIC_IMPORT = /\b(?:import|export)\s*(?:[^"'()]*?\bfrom\s*)?["']((?:\.{1,2}\/|\/)[^"']+\.m?js)["']/g;
const DYNAMIC_IMPORT = /\bimport\(\s*[`"']((?:\.{1,2}\/|\/)[^`"']+\.m?js)[`"']\s*\)/g;
const UP_FRONT_JS_BUDGET = 75 * 1024;

function resolveLocal(from: string, spec: string): string {
  return spec.startsWith("/") ? path.join(DIST_DIR, spec.replace(/^\//, "")) : path.resolve(path.dirname(from), spec);
}

function collectJs(page: Document): { upFront: Set<string>; lazy: Set<string> } {
  const upFront = new Set<string>();
  const lazy = new Set<string>();
  const queue: string[] = [];
  for (const s of page.querySelectorAll("script")) {
    const src = s.getAttribute("src");
    if (src?.startsWith("/")) queue.push(path.join(DIST_DIR, src.replace(/^\//, "")));
    else if (!src) {
      for (const m of (s.textContent ?? "").matchAll(STATIC_IMPORT)) {
        queue.push(resolveLocal(path.join(DIST_DIR, "x.js"), m[1]!));
      }
    }
  }
  while (queue.length) {
    const file = queue.pop()!;
    if (upFront.has(file) || !existsSync(file)) continue;
    upFront.add(file);
    const srcText = readFileSync(file, "utf8");
    for (const m of srcText.matchAll(STATIC_IMPORT)) queue.push(resolveLocal(file, m[1]!));
    for (const m of srcText.matchAll(DYNAMIC_IMPORT)) lazy.add(resolveLocal(file, m[1]!));
  }
  for (const f of upFront) lazy.delete(f);
  return { upFront, lazy };
}

function gzipBytes(files: Iterable<string>): number {
  return [...files].filter(existsSync).reduce((sum, f) => sum + gzipSync(readFileSync(f)).length, 0);
}

const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("/team/ Colympus 10-teammate 3D roster", () => {
  const source = readDist("team/index.html");
  const page = new DOMParser().parseFromString(source, "text/html");
  const grid = page.querySelector("#colympus-team");

  it("renders #colympus-team with track filter pills and a global motion pause toggle", () => {
    expect(grid).not.toBeNull();
    const pills = [...grid!.querySelectorAll<HTMLButtonElement>("button[data-team-track]")];
    expect(pills.map((b) => b.dataset.teamTrack)).toEqual(TEAMMATE_TRACKS.map((t) => t.id));
    expect(pills.map((b) => text(b))).toEqual(["All", "Community", "Growth", "Build"]);
    expect(pills[0]!.getAttribute("aria-pressed")).toBe("true");

    const pauseBtn = grid!.querySelector<HTMLButtonElement>("button[data-team-motion-toggle]");
    expect(pauseBtn).not.toBeNull();
    expect(pauseBtn!.textContent?.trim()).toBe("Pause 3D motion");
    expect(pauseBtn!.getAttribute("aria-pressed")).toBe("false");
  });

  it("renders all 10 Colympus Hero Agents with valid GLBs, props, deferred loading on 2..9, disclosures, and click-to-talk dialogs", () => {
    const cards = [...grid!.querySelectorAll<HTMLElement>("[data-colympus-teammate]")];
    expect(cards.map((c) => c.dataset.colympusTeammate)).toEqual(COLYMPUS_TEAM_ROSTER.map((m) => m.slug));

    for (const [index, member] of COLYMPUS_TEAM_ROSTER.entries()) {
      const card = cards[index]!;
      expect(card.dataset.teamTrack, member.slug).toBe(member.track);

      const stage = card.querySelector<HTMLElement>("[data-npc-model]");
      expect(stage, member.slug).not.toBeNull();
      expect(stage!.getAttribute("data-npc-model"), member.slug).toBe(member.modelUrl);
      expect(stage!.getAttribute("data-npc-prop"), member.slug).toBe(member.prop);
      expect(existsSync(path.join(DIST_DIR, member.modelUrl.replace(/^\//, ""))), member.modelUrl).toBe(true);

      if (index < 2) {
        expect(stage!.hasAttribute("data-npc-defer"), member.slug).toBe(false);
      } else {
        expect(stage!.getAttribute("data-npc-defer"), member.slug).toBe("interaction");
      }

      const fallbackImg = stage!.querySelector<HTMLImageElement>("img.npc-stage__fallback");
      expect(fallbackImg?.getAttribute("loading"), member.slug).toBe("lazy");
      expect(fallbackImg?.getAttribute("src"), member.slug).toBe(member.posterSrc);

      const cardDisclosure = card.querySelector(".colympus-team__disclosure[data-disclosure]");
      expect(cardDisclosure, member.slug).not.toBeNull();
      expect(cardDisclosure!.closest("[hidden], [aria-hidden='true'], .visually-hidden"), member.slug).toBeNull();
      expect(text(cardDisclosure), member.slug).toContain("Hero Agent");
      if (member.slug === "legallas") {
        expect(text(cardDisclosure)).toContain("Not a lawyer or law firm");
      }
      if (member.slug === "guildalf") {
        expect(text(cardDisclosure)).toContain("People moderate");
        expect(text(cardDisclosure)).toContain("never");
      }

      const dialog = card.querySelector<HTMLDialogElement>("dialog[data-npc-dialog]");
      expect(dialog, member.slug).not.toBeNull();
      expect(dialog!.getAttribute("closedby"), member.slug).toBe("any");
      expect(dialog!.hasAttribute("aria-labelledby"), member.slug).toBe(true);
      expect(text(dialog), member.slug).toContain(member.intro);
      for (const bullet of member.askMeAbout) {
        expect(text(dialog), member.slug).toContain(bullet);
      }
      if (member.appPage) {
        expect(dialog!.querySelector(`a[href="${member.appPage}"]`), member.slug).not.toBeNull();
      }
      expect(dialog!.querySelector('a[href="/colympus/"]'), member.slug).not.toBeNull();
      const dialogDisclosure = dialog!.querySelector("[data-disclosure]");
      expect(dialogDisclosure, member.slug).not.toBeNull();
      expect(text(dialogDisclosure), member.slug).toContain("Hero Agent");
    }
  });

  it("keeps /team/ up-front JS <= 75 KB gzipped and splits Three.js/prop code into lazy chunks", () => {
    const { upFront, lazy } = collectJs(page);
    const upFrontGz = gzipBytes(upFront);
    const lazyGz = gzipBytes(lazy);
    console.info(
      `/team/: up front ${(upFrontGz / 1024).toFixed(1)} KB gzipped, on demand ${(lazyGz / 1024).toFixed(1)} KB gzipped`,
    );
    expect(upFrontGz).toBeLessThanOrEqual(UP_FRONT_JS_BUDGET);
    expect([...upFront].some((f) => /npc-stage-3d|npc-props|stage-shared|three/i.test(path.basename(f)))).toBe(false);
  });

  it("passes axe structure and ARIA checks", async () => {
    expect(await axeViolations(source)).toEqual([]);
  });
});
