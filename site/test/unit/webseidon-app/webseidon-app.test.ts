import { describe, expect, it } from "vitest";

import {
  AI_APPS,
  buyState,
  CHECKOUT,
  COMPARE,
  INSTALL_STEPS,
  isPlaceholder,
  NEEDS,
  OWN_ACCOUNT,
  SALE,
  type Store,
  storeProblem,
  STORES,
} from "../../../src/lib/webseidon-app/webseidon-app";

const LISTED: Record<Store["os"], string> = {
  mac: "https://apps.apple.com/us/app/webseidon-app/id1234567890?mt=12",
  windows: "https://apps.microsoft.com/detail/9ABCDEFGHJKL",
};

describe("/webseidon-app/ config", () => {
  it("lists Mac App Store and Microsoft Store only at $99 with zero Linux or Stripe rows", () => {
    expect(SALE.price).toBe("$99");
    expect(STORES.map((s) => s.os)).toEqual(["mac", "windows"]);
    expect(STORES.every(isPlaceholder)).toBe(true);
    expect(AI_APPS).not.toContain("ChatGPT");
    expect(COMPARE.length).toBeGreaterThanOrEqual(6);
    expect(NEEDS.length).toBe(3);
    expect(INSTALL_STEPS.length).toBe(6);
    expect(OWN_ACCOUNT.title).toContain("yours");
  });

  it("blocks live sales when any placeholder remains, and accepts valid store URLs", () => {
    expect(buyState(CHECKOUT).noindex).toBe(true);
    expect(buyState(CHECKOUT).options.every((o) => o.store === null)).toBe(true);
    expect(() => buyState({ mode: "live" }, STORES)).toThrow(/still a placeholder/);
    const live = buyState({ mode: "live" }, STORES.map((s) => ({ ...s, url: LISTED[s.os] })));
    expect(live.noindex).toBe(false);
    expect(live.options.map((o) => o.store?.href)).toEqual([LISTED.mac, LISTED.windows]);
  });

  it("validates Mac App Store and Microsoft Store listing regexes strictly", () => {
    expect(storeProblem({ ...STORES[0]!, url: "http://apps.apple.com/app/id123" })).toMatch(/Mac App Store/);
    expect(storeProblem({ ...STORES[1]!, url: "https://apps.microsoft.com/detail/bad" })).toMatch(/Microsoft Store/);
  });
});
