// Shared DOM verification helper for Wave 1 character NPC pages.
// Keeps up-front JS budget (<= 75 KB gzipped) and lazy Three.js/prop splitting
// enforced identically on every character page.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

import { expect } from "vitest";

import type { NpcPropId } from "../../src/components/colympus/npc-props";
import { DIST_DIR } from "./pages";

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

export interface ExpectNpcStageOptions {
  slug: string;
  modelUrl: string;
  posterSrc: string;
  prop: NpcPropId;
}

export function expectCharacterNpcStage(page: Document, main: Element, opts: ExpectNpcStageOptions): void {
  const npc = main.querySelector<HTMLElement>(`[data-character-npc="${opts.slug}"]`);
  expect(npc, `missing [data-character-npc="${opts.slug}"]`).not.toBeNull();
  expect(npc!.getAttribute("role")).toBe("group");
  expect(npc!.getAttribute("aria-label")).toMatch(/^Interactive 3D scene of .+,\s+.+$/);

  const stage = npc!.querySelector<HTMLElement>(`[data-npc-model="${opts.modelUrl}"]`);
  expect(stage, `missing [data-npc-model="${opts.modelUrl}"]`).not.toBeNull();
  expect(stage!.getAttribute("data-npc-prop")).toBe(opts.prop);
  expect(stage!.getAttribute("aria-haspopup")).toBe("dialog");
  expect(stage!.getAttribute("aria-controls")).toBe(`npc-quest-dialog-${opts.slug}`);
  expect(stage!.querySelector(".npc-stage__quest-mark")).not.toBeNull();
  expect(stage!.querySelector("canvas")?.getAttribute("aria-hidden")).toBe("true");

  const pauseBtn = npc!.querySelector<HTMLButtonElement>("button[data-npc-pause]");
  expect(pauseBtn, "missing sibling button[data-npc-pause]").not.toBeNull();
  expect(pauseBtn!.parentElement).toBe(npc);
  expect(pauseBtn!.closest("a")).toBeNull();
  expect(pauseBtn!.getAttribute("aria-pressed")).toBe("false");
  expect(pauseBtn!.hasAttribute("hidden")).toBe(true);
  expect(pauseBtn!.textContent?.trim()).toBe("Pause motion");

  const fallback = stage!.querySelector<HTMLImageElement>("img.npc-stage__fallback");
  expect(fallback).not.toBeNull();
  expect(fallback!.getAttribute("src")).toBe(opts.posterSrc);
  expect(fallback!.getAttribute("aria-hidden")).toBe("true");

  const dialog = npc!.querySelector<HTMLDialogElement>("dialog[data-npc-dialog]");
  expect(dialog).not.toBeNull();
  expect(dialog!.id).toBe(`npc-quest-dialog-${opts.slug}`);
  expect(dialog!.hasAttribute("hidden")).toBe(true);
  expect(dialog!.querySelector('a[href="/colympus/"]')).not.toBeNull();
  expect(dialog!.querySelector("[data-npc-close]")).not.toBeNull();

  expect(existsSync(path.join(DIST_DIR, opts.modelUrl.replace(/^\//, "")))).toBe(true);
  expect(existsSync(path.join(DIST_DIR, opts.posterSrc.replace(/^\//, "")))).toBe(true);

  const { upFront, lazy } = collectJs(page);
  const upFrontGz = gzipBytes(upFront);
  const lazyGz = gzipBytes(lazy);
  console.info(
    `/${opts.slug}-app/: up front ${(upFrontGz / 1024).toFixed(1)} KB gzipped, on demand ${(lazyGz / 1024).toFixed(1)} KB gzipped`,
  );
  expect(upFrontGz).toBeLessThanOrEqual(UP_FRONT_JS_BUDGET);
  expect([...upFront].some((f) => /npc-stage-3d|npc-props|stage-shared|three/i.test(path.basename(f)))).toBe(false);
}
