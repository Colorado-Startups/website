import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { REGION_IDS } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { readDist } from "../pages";

const html = readDist("index.html");
const home = new DOMParser().parseFromString(html, "text/html");
const SITE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const readSource = (rel: string) => readFileSync(path.join(SITE_DIR, rel), "utf8");

describe("Cartographer's Colorado Atlas on #home-map", () => {
  const map = home.querySelector("figure#home-map")!;

  it("renders gilded corner framing and a decorative compass rose outside .colorado-map__drawing", () => {
    const corners = map.querySelector(".colorado-map__corners");
    expect(corners).not.toBeNull();
    expect(corners?.getAttribute("aria-hidden")).toBe("true");
    expect(corners?.querySelectorAll(".colorado-map__corner")).toHaveLength(4);

    const compass = map.querySelector("svg.colorado-map__compass");
    expect(compass).not.toBeNull();
    expect(compass?.getAttribute("aria-hidden")).toBe("true");
    expect(compass?.closest(".colorado-map__drawing")).toBeNull();
  });

  it("arms the lazy 3D live map on #home-map with zero static MapLibre scripts", () => {
    expect(map.hasAttribute("data-colorado-map")).toBe(true);
    const open = map.querySelector<HTMLButtonElement>("[data-map-open]");
    expect(open).not.toBeNull();
    expect(open?.textContent?.trim()).toBe("Explore 3D Map");
    for (const cls of ["btn", "btn--gold", "btn--lg", "colorado-map__open"]) {
      expect(open?.classList.contains(cls), cls).toBe(true);
    }
    expect(open?.hasAttribute("hidden")).toBe(true);
    expect(map.querySelector("[data-map-canvas]")).not.toBeNull();
    const scripts = [...home.querySelectorAll("script[src]")].map((s) => s.getAttribute("src")!);
    expect(scripts.some((s) => /maplibre/i.test(s))).toBe(false);
  });

  it("centers the Explore 3D Map CTA, reserves its height, and keeps [hidden] working over .btn", () => {
    const src = readSource("src/components/map/ColoradoMap.astro");
    expect(src).toMatch(/\.colorado-map__actions\s*\{[^}]*justify-content:\s*center/);
    expect(src).toMatch(/\.colorado-map__actions\s*\{[^}]*min-height:\s*[^;]*--size-control-lg/);
    expect(src).toMatch(/\.colorado-map__open\[hidden\]\s*\{[^}]*display:\s*none/);
  });
});

describe("Animated Region Games stage in Where.astro", () => {
  const rows = [...home.querySelectorAll<HTMLTableRowElement>("table[data-zone-counts] tbody tr[data-zone-row]")];
  const expectedClipRegions = [
    "photon-mountain",
    "fluxon-ridge",
    "plasma-prairie",
    "neuron-basin",
    "graviton-upland",
    "therma-mesa",
    "zeolite-plateau",
  ].sort();

  it("gives all 7 regions distinct --region-color styles, crests, and momentum bars", () => {
    expect(rows).toHaveLength(7);
    const ids = rows.map((r) => r.getAttribute("data-zone-row")!).sort();
    expect(ids).toEqual([...REGION_IDS].sort());

    const colors = new Set<string>();
    for (const row of rows) {
      const style = row.getAttribute("style") ?? "";
      const color = style.match(/--region-color:\s*([^;]+)/)?.[1]?.trim();
      expect(color, row.dataset.zoneRow).toBeTruthy();
      colors.add(color!);
      expect(row.querySelector("[data-crest-stage] img.zones__crest")).not.toBeNull();
      expect(row.querySelector(".zones__track .zones__bar")).not.toBeNull();
    }
    expect(colors.size).toBe(7);
  });

  it("configures hover/focus crest clips safely with no autoplay, no poster, and no data-region-clip", () => {
    expect(html).not.toContain("data-region-clip");
    const clipRows = rows.filter((r) => r.querySelector("video[data-crest-clip]") !== null);
    expect(clipRows.map((r) => r.getAttribute("data-zone-row")!).sort()).toEqual(expectedClipRegions);

    for (const row of clipRows) {
      const video = row.querySelector<HTMLVideoElement>("video[data-crest-clip]")!;
      expect(video.hasAttribute("muted")).toBe(true);
      expect(video.hasAttribute("loop")).toBe(false);
      expect(video.hasAttribute("playsinline")).toBe(true);
      expect(video.getAttribute("preload")).toBe("none");
      expect(video.getAttribute("aria-hidden")).toBe("true");
      expect(video.hasAttribute("autoplay")).toBe(false);
      expect(video.hasAttribute("poster")).toBe(false);
      expect(video.hasAttribute("src")).toBe(false);
      const sources = [...video.querySelectorAll("source")].map((s) => s.getAttribute("type"));
      expect(sources).toEqual(["video/webm", "video/mp4"]);
    }
  });

  it("stays strictly light-only across ColoradoMap.astro and Where.astro", () => {
    for (const file of ["src/components/map/ColoradoMap.astro", "src/components/home/sections/Where.astro"]) {
      const src = readSource(file);
      expect(src, file).not.toContain("prefers-color-scheme: dark");
      expect(src, file).not.toContain('[data-theme="dark"]');
      expect(src.toUpperCase(), file).not.toContain("#000A33");
    }
  });
});
