import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

import { REGION_IDS } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { axeViolations } from "./l9/axe";
import { DIST_DIR, readDist } from "./pages";

const doc = (rel: string) => new DOMParser().parseFromString(readDist(rel), "text/html");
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

const GLB_REGIONS = REGION_IDS.filter((id) => id !== "helios-mesa");

describe("lazy 3D crest viewers over the built site", () => {
  it("never renders crest viewers or loads crest-stage-3d up front on /", () => {
    const home = doc("index.html");
    expect(home.querySelectorAll("[data-crest-viewer]")).toHaveLength(0);
    const { upFront } = jsOf(home);
    expect([...upFront].some((f) => /crest-stage-3d|quest-stage-3d|stage-shared|three/i.test(path.basename(f)))).toBe(false);
    const upFrontBytes = gz(upFront);
    expect(upFrontBytes).toBeLessThanOrEqual(75 * 1024);
  });

  it.each([
    ...GLB_REGIONS.map((id) => ({ file: `regions/${id}/index.html`, id })),
    { file: "colympus/index.html", id: "colorado-startups" },
  ])("$file renders lazy 3D crest viewer for $id with GLB on disk and dynamic Three.js chunk", ({ file, id }) => {
    const html = readDist(file);
    const page = doc(file);
    const viewer = page.querySelector<HTMLElement>(`[data-crest-viewer="${id}"]`);
    expect(viewer, file).not.toBeNull();
    const modelUrl = viewer!.getAttribute("data-crest-model");
    expect(modelUrl, file).toBe(`/art/brand/3d/${id}.glb`);
    expect(existsSync(path.join(DIST_DIR, modelUrl!.replace(/^\//, ""))), modelUrl!).toBe(true);

    const img = viewer!.querySelector<HTMLImageElement>("img.crest-viewer__poster");
    expect(img, file).not.toBeNull();
    expect(img!.getAttribute("loading"), file).toBe("lazy");
    expect(img!.getAttribute("fetchpriority"), file).not.toBe("high");
    const posterSrc = img!.getAttribute("src") ?? "";
    expect(existsSync(path.join(DIST_DIR, posterSrc.replace(/^\//, ""))), posterSrc).toBe(true);

    expect(viewer!.querySelector("[data-crest-activate]"), file).not.toBeNull();
    expect(viewer!.querySelector("[data-crest-pause]"), file).not.toBeNull();
    expect(viewer!.querySelector("[data-crest-reset]"), file).not.toBeNull();
    expect(html).not.toMatch(/#000(?:000)?\b|prefers-color-scheme\s*:\s*dark/i);

    const { upFront, lazy } = jsOf(page);
    expect([...upFront].some((f) => /crest-stage-3d|stage-shared|three/i.test(path.basename(f))), "three up front").toBe(false);
    expect([...lazy].some((f) => /crest-stage-3d/i.test(path.basename(f))), "crest-stage-3d lazy").toBe(true);
  });

  it("/regions/helios-mesa/ renders the clean 2D fallback without broken GLB references", () => {
    const page = doc("regions/helios-mesa/index.html");
    const viewer = page.querySelector<HTMLElement>('[data-crest-viewer="helios-mesa"]');
    expect(viewer).not.toBeNull();
    expect(viewer!.hasAttribute("data-crest-model")).toBe(false);
    expect(viewer!.querySelector("[data-crest-activate]")).toBeNull();
    const img = viewer!.querySelector<HTMLImageElement>("img.crest-viewer__poster");
    expect(img?.getAttribute("src")).toBe("/art/brand/helios-mesa-512-512.webp");
    expect(img?.getAttribute("loading")).toBe("lazy");
    expect(existsSync(path.join(DIST_DIR, "art/brand/helios-mesa-512-512.webp"))).toBe(true);
  });

  it("passes axe-core checks across /, /regions/, /regions/photon-mountain/, /regions/helios-mesa/, /leaderboards/, and /colympus/", { timeout: 60_000 }, async () => {
    for (const file of [
      "index.html",
      "regions/index.html",
      "regions/photon-mountain/index.html",
      "regions/helios-mesa/index.html",
      "leaderboards/index.html",
      "colympus/index.html",
    ]) {
      expect(await axeViolations(readDist(file)), file).toEqual([]);
    }
  });
});
