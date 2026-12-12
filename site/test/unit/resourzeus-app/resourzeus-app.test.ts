import { describe, expect, it } from "vitest";

import {
  AI_APPS,
  buyState,
  NEVER_OFFER,
  SALE,
  storeProblem,
  STORES,
} from "../../../src/lib/resourzeus-app/resourzeus-app";

const GOOD_LINKS = {
  mac: "https://apps.apple.com/us/app/resourzeus-app/id1234567890?mt=12",
  windows: "https://apps.microsoft.com/detail/9NBLGGH5L9XT",
} as const;

describe("/resourzeus-app/ config", () => {
  it("allows closed mode with empty store URLs and requires real store links when live", () => {
    const closed = buyState({ mode: "closed" });
    expect(closed.noindex).toBe(true);
    expect(closed.options.every((o) => o.store === null)).toBe(true);

    expect(() => buyState({ mode: "live" }, STORES)).toThrow(/still a placeholder/);

    const live = buyState(
      { mode: "live" },
      STORES.map((s) => ({ ...s, url: GOOD_LINKS[s.os] })),
    );
    expect(live.noindex).toBe(false);
    expect(live.options[0]?.store?.href).toBe(GOOD_LINKS.mac);
    expect(live.options[1]?.store?.href).toBe(GOOD_LINKS.windows);
  });

  it("validates Mac App Store and Microsoft Store link formats strictly", () => {
    expect(storeProblem({ ...STORES[0]!, url: GOOD_LINKS.mac })).toBeNull();
    expect(storeProblem({ ...STORES[1]!, url: GOOD_LINKS.windows })).toBeNull();
    expect(storeProblem({ ...STORES[0]!, url: "https://evil.example/us/app/resourzeus-app/id123" })).toMatch(/Mac App Store/);
    expect(storeProblem({ ...STORES[1]!, url: "https://apps.microsoft.com/detail/bad" })).toMatch(/Microsoft Store/);
  });

  it("locks $99 pricing, approved 8 AI clients, and banned AI client exclusion", () => {
    expect(SALE.price).toBe("$99");
    expect(AI_APPS).toHaveLength(8);
    for (const banned of NEVER_OFFER) {
      expect((AI_APPS as readonly string[]).includes(banned)).toBe(false);
    }
  });
});
