// Page polish, #428, over the built site (run `npm run build` first;
// test:content does). Since 2026-11-16 the log leads /dispatches/ (Paul:
// "they're supposed to be getting info"), and the Publicus portrait closes
// the page under it with its disclosure, so it loads lazily like every other
// keeper portrait: Portrait's default.
import { describe, expect, it } from "vitest";

import { readDist } from "../pages";

const doc = (route: string) => new DOMParser().parseFromString(readDist(route), "text/html");

describe("keeper portrait loading (#428)", () => {
  it("keeps Hero Agent poster images on /team/ and /agents/ lazy, with no raised priority", () => {
    for (const route of ["team/index.html", "agents/index.html"]) {
      const imgs = [...doc(route).querySelectorAll("main .npc-stage__fallback")];
      expect(imgs.length, route).toBeGreaterThan(0);
      for (const img of imgs) {
        expect(img.getAttribute("loading"), route).toBe("lazy");
        expect(img.getAttribute("fetchpriority"), route).not.toBe("high");
      }
    }
  });
});
