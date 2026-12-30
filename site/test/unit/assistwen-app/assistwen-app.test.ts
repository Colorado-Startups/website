import { describe, expect, it } from "vitest";

import {
  AI_APPS,
  AI_HOST_GROUPS,
  ASSISTWEN_DISCLOSURE,
  buyState,
  CHECKOUT,
  COMPARE,
  HOST_ARCHITECTURE,
  INSTALL_STEPS,
  isPlaceholder,
  META_DESCRIPTION,
  NEEDS,
  OWN_ACCOUNT,
  type Store,
  storeProblem,
  STORE_NOTES,
  STORES,
} from "../../../src/lib/assistwen-app/assistwen-app";

const LISTED: Record<Store["os"], string> = {
  mac: "https://apps.apple.com/us/app/assistwen-app/id1234567890?mt=12",
  windows: "https://apps.microsoft.com/detail/9ABCDEFGHJKL",
};

const NEVER_OFFER = ["Bard", "AI Studio", "Meta AI"];

describe("/assistwen-app/ config", () => {
  it("lists Mac App Store and Microsoft Store only, leads with Hermes/OpenCode/Devin, and keeps zero pricing, Linux, or Stripe copy", () => {
    expect(CHECKOUT.mode).toBe("closed");
    expect(STORES.map((s) => s.os)).toEqual(["mac", "windows"]);
    expect(STORES.every(isPlaceholder)).toBe(true);
    expect(AI_HOST_GROUPS.map((g) => g.id)).toEqual(["light-side", "dark-side"]);
    expect(AI_HOST_GROUPS[0]!.hosts.slice(0, 3)).toEqual(["Hermes", "OpenCode", "Zed"]);
    expect(AI_HOST_GROUPS[0]!.hosts).not.toContain("Devin");
    expect(AI_HOST_GROUPS[1]!.hosts).toContain("Devin");
    for (const bad of NEVER_OFFER) {
      expect(AI_APPS.join(" ")).not.toMatch(new RegExp(`\\b${bad}\\b`, "i"));
    }
    expect(AI_APPS).not.toContain("Cursor");
    expect(
      JSON.stringify({
        STORES,
        STORE_NOTES,
        COMPARE,
        NEEDS,
        INSTALL_STEPS,
        OWN_ACCOUNT,
        ASSISTWEN_DISCLOSURE,
        AI_APPS,
      }),
    ).not.toMatch(/\b(Linux|Flathub|Stripe|SFTP)\b/i);
    expect(JSON.stringify({ STORES, STORE_NOTES, COMPARE, INSTALL_STEPS, META_DESCRIPTION })).not.toMatch(/\$99\.99|\$499\.99/);
    expect(NEEDS.length).toBe(3);
    expect(INSTALL_STEPS.length).toBe(5);
    expect(OWN_ACCOUNT.title).toContain("yours");
    expect(ASSISTWEN_DISCLOSURE).toContain("Assistwen");
  });

  it("blocks live sales when any placeholder remains, describes Colympus unlock when live, and keeps zero Linux copy", () => {
    const closed = buyState(CHECKOUT);
    expect(closed.noindex).toBe(false);
    expect(closed.options.every((o) => o.store === null)).toBe(true);
    expect(closed.note).not.toMatch(/\bLinux\b/i);
    expect(() => buyState({ mode: "live" }, STORES)).toThrow(/still a placeholder/);
    expect(() =>
      buyState({ mode: "closed" }, [{ ...STORES[0]!, url: "https://evil.example/mac" }, STORES[1]!]),
    ).toThrow(/Mac App Store/);
    const live = buyState({ mode: "live" }, STORES.map((s) => ({ ...s, url: LISTED[s.os] })));
    expect(live.noindex).toBe(false);
    expect(live.options.map((o) => o.store?.href)).toEqual([LISTED.mac, LISTED.windows]);
    expect(live.note).toContain("inside Colympus");
    expect(live.note).not.toMatch(/^Install from/);
    expect(live.note).not.toMatch(/\bLinux\b/i);
  });

  it("validates Mac App Store and Microsoft Store listing regexes strictly", () => {
    expect(storeProblem({ ...STORES[0]!, url: "http://apps.apple.com/app/id123" })).toMatch(/Mac App Store/);
    expect(storeProblem({ ...STORES[0]!, url: "https://evil.example/us/app/assistwen-app/id123" })).toMatch(/Mac App Store/);
    expect(storeProblem({ ...STORES[1]!, url: "https://apps.microsoft.com/detail/bad" })).toMatch(/Microsoft Store/);
    expect(storeProblem({ ...STORES[1]!, url: "https://apps.microsoft.com/detail/9ABCDEFGHJKL?hl=en-us" })).toMatch(/Microsoft Store/);
  });

  it("keeps META_DESCRIPTION concise (50 to 160 chars) and AI_HOST_GROUPS synced with zero Linux or counts", () => {
    expect(META_DESCRIPTION.length).toBeGreaterThanOrEqual(50);
    expect(META_DESCRIPTION.length).toBeLessThanOrEqual(160);
    expect(META_DESCRIPTION).not.toMatch(/\bLinux\b|\$99\.99|\$499\.99/i);
    expect(AI_HOST_GROUPS.flatMap((g) => g.hosts)).toEqual([...AI_APPS]);
    expect(HOST_ARCHITECTURE.summary).toContain("Hermes, OpenCode, Zed");
    expect(HOST_ARCHITECTURE.summary).toContain("Devin");
  });
});
