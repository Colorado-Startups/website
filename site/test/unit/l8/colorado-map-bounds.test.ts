import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { initialFitBounds, tiltedFitBoundsOptions } from "../../../src/components/map/colorado-map.client";
import { COLORADO_BOUNDS, zoneBounds } from "../../../src/lib/regions/colorado-geo";

describe("colorado-map 3D startup and reset bounds", () => {
  it("selects statewide or single-zone bounds", () => {
    expect(initialFitBounds(undefined)).toEqual(COLORADO_BOUNDS);
    expect(initialFitBounds("plasma-prairie")).toEqual(zoneBounds("plasma-prairie"));
  });

  it("returns shared tilted fitBounds options for statewide and zone maps", () => {
    const statewideReset = tiltedFitBoundsOptions(undefined, false);
    expect(statewideReset).toEqual({ padding: 20, pitch: 40, bearing: -10 });
    expect("duration" in statewideReset).toBe(false);

    expect(tiltedFitBoundsOptions(undefined, false, 750)).toEqual({
      padding: 20,
      pitch: 40,
      bearing: -10,
      duration: 750,
    });

    expect(tiltedFitBoundsOptions("zeolite-plateau", false, 750)).toEqual({
      padding: 32,
      pitch: 46,
      bearing: -14,
      duration: 750,
    });

    expect(tiltedFitBoundsOptions(undefined, true, 750)).toEqual({
      padding: 20,
      pitch: 40,
      bearing: -10,
      duration: 0,
    });

    expect(tiltedFitBoundsOptions("zeolite-plateau", true)).toEqual({
      padding: 32,
      pitch: 46,
      bearing: -14,
      duration: 0,
    });
  });

  it("refits bounds during post-idle startup tilt instead of calling easeTo", () => {
    const source = readFileSync(
      path.resolve(process.cwd(), "src/components/map/colorado-map.client.ts"),
      "utf8",
    );
    const idleStart = source.indexOf('map.once("idle"');
    expect(idleStart).toBeGreaterThan(-1);
    const idleBlock = source.slice(idleStart, source.indexOf("try {", idleStart));
    expect(idleBlock).toContain("map.fitBounds(initialFitBounds(zone), tiltedFitBoundsOptions(zone, still, 750));");
    expect(idleBlock).not.toContain("map.easeTo");
  });
});
