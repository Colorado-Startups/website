import { describe, expect, it } from "vitest";

import {
  ADVENTURES,
  AI_APPS,
  AI_HOST_GROUPS,
  buyState,
  CALENDRIEL_DISCLOSURE,
  CALENDRIEL_REPO_SLUG,
  CHECKOUT,
  COMPARE,
  HOST_ARCHITECTURE,
  INSTALL_STEPS,
  isPlaceholder,
  META_DESCRIPTION,
  NEEDS,
  OWN_ACCOUNT,
  PRICING_TIERS,
  SALE,
  type Store,
  storeProblem,
  STORE_NOTES,
  STORES,
} from "../../../src/lib/calendriel-app/calendriel-app";

const LISTED: Record<Store["os"], string> = {
  mac: "https://apps.apple.com/us/app/calendriel-app/id1234567890?mt=12",
  windows: "https://apps.microsoft.com/detail/9ABCDEFGHJKL",
};

const NEVER_OFFER = ["ChatGPT", "OpenAI", "GPT", "Bard", "AI Studio", "Grok", "xAI", "Meta AI"];

describe("/calendriel-app/ config", () => {
  it("lists Mac App Store and Microsoft Store at $99.99, free Apache-2.0 for Linux, 3 Loops, and zero Stripe", () => {
    expect(SALE.price).toBe("$99.99");
    expect(STORES.map((s) => s.os)).toEqual(["mac", "windows"]);
    expect(STORES.every(isPlaceholder)).toBe(true);
    for (const bad of NEVER_OFFER) {
      expect(AI_APPS.join(" ")).not.toMatch(new RegExp(`\\b${bad}\\b`, "i"));
    }
    expect(AI_APPS).not.toContain("Cursor");
    expect(AI_APPS).toEqual(["Claude", "OpenCode", "Devin", "Zed", "Goose", "Copilot", "Gemini", "Antigravity"]);
    expect(ADVENTURES.map((a) => a.name)).toEqual([
      "Local Topic & Region Calendar",
      "Edge Mirror & /mcp (2026-07-28)",
      "Dual-Loop Mirror of Events",
    ]);
    expect(COMPARE.length).toBeGreaterThanOrEqual(7);
    expect(COMPARE.find((r) => r.row === "Computers")?.free).toMatch(/Linux.*Apache-2\.0|Apache-2\.0.*Linux/i);
    expect(JSON.stringify({ COMPARE, STORE_NOTES, STORES })).not.toMatch(/\b(Flathub|Stripe|SFTP)\b/i);
    expect(NEEDS.length).toBe(3);
    expect(INSTALL_STEPS.length).toBe(6);
    expect(INSTALL_STEPS[0]?.text).toContain(SALE.price);
    expect(INSTALL_STEPS.at(-1)?.title).toBe("Launch & Share");
    expect(OWN_ACCOUNT.title).toContain("yours");
    expect(CALENDRIEL_REPO_SLUG).toBe("Colorado-Startups/calendriel");
    expect(CALENDRIEL_DISCLOSURE).toContain("AI agent");
  });

  it("blocks live sales when any placeholder remains, and accepts valid store URLs", () => {
    expect(buyState(CHECKOUT).noindex).toBe(true);
    expect(buyState(CHECKOUT).options.every((o) => o.store === null)).toBe(true);
    expect(() => buyState({ mode: "live" }, STORES)).toThrow(/still a placeholder/);
    expect(() =>
      buyState({ mode: "closed" }, [{ ...STORES[0]!, url: "https://evil.example/mac" }, STORES[1]!]),
    ).toThrow(/Mac App Store/);
    const live = buyState({ mode: "live" }, STORES.map((s) => ({ ...s, url: LISTED[s.os] })));
    expect(live.noindex).toBe(false);
    expect(live.options.map((o) => o.store?.href)).toEqual([LISTED.mac, LISTED.windows]);
    expect(live.note).toContain("inside Colympus");
  });

  it("validates Mac App Store and Microsoft Store listing regexes strictly", () => {
    expect(storeProblem({ ...STORES[0]!, url: "http://apps.apple.com/app/id123" })).toMatch(/Mac App Store/);
    expect(storeProblem({ ...STORES[0]!, url: "https://evil.example/us/app/calendriel-app/id123" })).toMatch(/Mac App Store/);
    expect(storeProblem({ ...STORES[1]!, url: "https://apps.microsoft.com/detail/bad" })).toMatch(/Microsoft Store/);
    expect(storeProblem({ ...STORES[1]!, url: "https://apps.microsoft.com/detail/9ABCDEFGHJKL?hl=en-us" })).toMatch(/Microsoft Store/);
  });

  it("keeps META_DESCRIPTION LinkedIn-ready (140 to 155 chars), AI_HOST_GROUPS synced, and 3 pricing tiers", () => {
    expect(META_DESCRIPTION.length).toBeGreaterThanOrEqual(140);
    expect(META_DESCRIPTION.length).toBeLessThanOrEqual(155);
    expect([...AI_HOST_GROUPS.flatMap((g) => g.hosts)].sort()).toEqual([...AI_APPS].sort());
    expect(HOST_ARCHITECTURE.summary).toContain(String(AI_APPS.length));
    expect(PRICING_TIERS.map((t) => t.price)).toEqual(["$99.99", "$499.99", "$0"]);
  });
});
