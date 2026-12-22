import { describe, expect, it } from "vitest";

import {
  AI_APPS,
  AI_HOST_GROUPS,
  buyState,
  CHECKOUT,
  COMPARE,
  DUAL_PILLARS,
  HOST_ARCHITECTURE,
  INSTALL_STEPS,
  isPlaceholder,
  LEADERBEARD_DISCLOSURE,
  LEADERBEARD_REPO_SLUG,
  META_DESCRIPTION,
  NEEDS,
  OWN_ACCOUNT,
  PRICING_TIERS,
  SALE,
  type Store,
  storeProblem,
  STORE_NOTES,
  STORES,
} from "../../../src/lib/leaderbeard-app/leaderbeard-app";

const LISTED: Record<Store["os"], string> = {
  mac: "https://apps.apple.com/us/app/leaderbeard-app/id1234567890?mt=12",
  windows: "https://apps.microsoft.com/detail/9ABCDEFGHJKL",
};

const NEVER_OFFER = ["ChatGPT", "OpenAI", "GPT", "Bard", "AI Studio", "Grok", "xAI", "Meta AI"];

describe("/leaderbeard-app/ config", () => {
  it("lists Mac App Store and Microsoft Store at $99.99, free Apache-2.0 Linux, dual pillars, and zero Stripe", () => {
    expect(SALE.price).toBe("$99.99");
    expect(STORES.map((s) => s.os)).toEqual(["mac", "windows"]);
    expect(STORES[0]!.url).toBe("");
    expect(STORES[1]!.url).toBe("https://apps.microsoft.com/detail/9P7JGK30560N");
    expect(AI_APPS).toEqual(["Claude", "OpenCode", "Devin", "Zed", "Goose", "Copilot", "Gemini", "open-weight models"]);
    for (const bad of NEVER_OFFER) {
      expect(AI_APPS.join(" ")).not.toMatch(new RegExp(`\\b${bad}\\b`, "i"));
    }
    expect(AI_APPS).not.toContain("Cursor");
    expect(DUAL_PILLARS.map((p) => p.pillar)).toEqual([
      "Verified Directory",
      "Proof Pillar ($ / #)",
      "Community Karma (1 to 5)",
      "2D Quadrant",
    ]);
    expect(COMPARE.length).toBeGreaterThanOrEqual(7);
    expect(COMPARE.find((r) => r.row === "Computers")?.free).toMatch(/Linux.*Apache-2\.0|Apache-2\.0.*Linux/i);
    expect(JSON.stringify({ COMPARE, STORE_NOTES, STORES })).not.toMatch(/\b(Flathub|Stripe|SFTP)\b/i);
    expect(NEEDS.length).toBe(3);
    expect(NEEDS[2]?.what).toContain("any Streamable HTTP MCP client");
    expect(INSTALL_STEPS.length).toBe(6);
    expect(INSTALL_STEPS[0]?.text).toContain(SALE.price);
    expect(OWN_ACCOUNT.title).toContain("yours");
    expect(LEADERBEARD_REPO_SLUG).toBe("Colorado-Startups/leaderbeard");
    expect(LEADERBEARD_DISCLOSURE).toBe("Leaderbeard is an AI agent run by Colorado Startups.");
  });

  it("supports Windows-first live sales with Mac coming soon, and blocks live sales when all links are placeholders", () => {
    expect(buyState(CHECKOUT).noindex).toBe(true);
    expect(buyState(CHECKOUT).options.every((o) => o.store === null && o.comingSoon === null)).toBe(true);
    const allEmpty = STORES.map((s) => ({ ...s, url: "" }));
    expect(() => buyState({ mode: "live" }, allEmpty)).toThrow(/still a placeholder/);
    expect(() =>
      buyState({ mode: "closed" }, [{ ...STORES[0]!, url: "https://evil.example/mac" }, STORES[1]!]),
    ).toThrow(/Mac App Store/);
    const windowsFirst = buyState({ mode: "live" }, STORES);
    expect(windowsFirst.noindex).toBe(false);
    expect(windowsFirst.options.find((o) => o.os === "windows")?.store?.href).toBe(STORES[1]!.url);
    expect(windowsFirst.options.find((o) => o.os === "mac")?.store).toBeNull();
    expect(windowsFirst.options.find((o) => o.os === "mac")?.comingSoon).toBe("Coming soon");
    expect(windowsFirst.note).toContain("Microsoft Store is live for Windows");
    expect(windowsFirst.note).toContain("inside Colympus");
    const macFirst = buyState({ mode: "live" }, [
      { ...STORES[0]!, url: LISTED.mac },
      { ...STORES[1]!, url: "" },
    ]);
    expect(macFirst.note).toContain("Mac App Store is live for Mac");
    expect(macFirst.note).toContain("Microsoft Store is coming soon");
    expect(macFirst.note).toContain("inside Colympus");
    const live = buyState({ mode: "live" }, STORES.map((s) => ({ ...s, url: LISTED[s.os] })));
    expect(live.noindex).toBe(false);
    expect(live.options.map((o) => o.store?.href)).toEqual([LISTED.mac, LISTED.windows]);
    expect(live.options.every((o) => o.comingSoon === null)).toBe(true);
    expect(live.note).toContain("inside Colympus");
  });

  it("validates Mac App Store and Microsoft Store listing regexes strictly", () => {
    expect(storeProblem({ ...STORES[0]!, url: "http://apps.apple.com/app/id123" })).toMatch(/Mac App Store/);
    expect(storeProblem({ ...STORES[0]!, url: "https://evil.example/us/app/leaderbeard-app/id123" })).toMatch(/Mac App Store/);
    expect(storeProblem({ ...STORES[1]!, url: "https://apps.microsoft.com/detail/bad" })).toMatch(/Microsoft Store/);
    expect(storeProblem({ ...STORES[1]!, url: "https://apps.microsoft.com/detail/9ABCDEFGHJKL?hl=en-us" })).toMatch(/Microsoft Store/);
  });

  it("keeps META_DESCRIPTION LinkedIn-ready (140 to 155 chars), AI_HOST_GROUPS synced, and 3 pricing tiers", () => {
    expect(META_DESCRIPTION.length).toBeGreaterThanOrEqual(140);
    expect(META_DESCRIPTION.length).toBeLessThanOrEqual(155);
    expect([...AI_HOST_GROUPS.flatMap((g) => g.hosts)].sort()).toEqual([...AI_APPS].sort());
    expect(HOST_ARCHITECTURE.summary).toContain("and any Streamable HTTP MCP client");
    expect(PRICING_TIERS.map((t) => t.price)).toEqual(["$99.99", "$499.99", "$0"]);
  });
});
