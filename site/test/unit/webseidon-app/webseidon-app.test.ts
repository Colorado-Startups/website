import { describe, expect, it } from "vitest";

import { PROJECT_AGENTS } from "../../../src/lib/agents/agents";
import {
  AI_APPS,
  AI_HOST_GROUPS,
  buyState,
  CHECKOUT,
  COMPARE,
  HIGHLIGHTS,
  HOST_ARCHITECTURE,
  INSTALL_STEPS,
  isPlaceholder,
  META_DESCRIPTION,
  NEEDS,
  OWN_ACCOUNT,
  PQ_AUTH_REPO,
  type Store,
  storeProblem,
  STORE_NOTES,
  STORES,
  WEBSEIDON_DISCLOSURE,
  WEBSEIDON_RELEASES,
  WEBSEIDON_REPO,
  WEBSEIDON_STUDIO,
  webseidonAgent,
} from "../../../src/lib/webseidon-app/webseidon-app";

const LISTED: Record<Store["os"], string> = {
  mac: "https://apps.apple.com/us/app/webseidon-app/id1234567890?mt=12",
  windows: "https://apps.microsoft.com/detail/9ABCDEFGHJKL",
};

const NEVER_OFFER = ["ChatGPT", "OpenAI", "GPT", "Bard", "AI Studio", "Grok", "xAI", "Meta AI"];

describe("/webseidon-app/ config", () => {
  it("lists Mac App Store and Microsoft Store without pricing, leads with Hermes/OpenCode/Devin, and keeps zero Linux or Stripe rows", () => {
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
    expect(COMPARE.length).toBeGreaterThanOrEqual(6);
    expect(COMPARE.find((r) => r.row === "Computers")?.free).toMatch(/Linux.*Apache-2\.0|Apache-2\.0.*Linux/i);
    expect(JSON.stringify({ appCols: COMPARE.map((r) => r.app), STORE_NOTES, STORES })).not.toMatch(/\b(Linux|Flathub|Stripe|SFTP)\b/i);
    expect(JSON.stringify({ COMPARE, STORE_NOTES, STORES })).not.toMatch(/\b(Flathub|Stripe|SFTP)\b/i);
    expect(JSON.stringify({ STORES, STORE_NOTES, COMPARE, INSTALL_STEPS, META_DESCRIPTION })).not.toMatch(/\$99\.99|\$499\.99/);
    expect(WEBSEIDON_RELEASES).toBe(`${WEBSEIDON_REPO}/releases`);
    expect(WEBSEIDON_STUDIO).toBe("https://webseidon-game.coloradostartups.workers.dev");
    expect(PQ_AUTH_REPO).toBe("https://github.com/Colorado-Startups/post-quantum-encrypted-logins");
    expect(HIGHLIGHTS.map((h) => h.id)).toContain("pq-auth-boundaries");
    expect(NEEDS.length).toBe(3);
    expect(INSTALL_STEPS.length).toBe(6);
    expect(OWN_ACCOUNT.title).toContain("yours");
    const agent = webseidonAgent();
    expect(agent).toBe(PROJECT_AGENTS.find((a) => a.repoUrl === WEBSEIDON_REPO));
    expect(WEBSEIDON_DISCLOSURE).toBe(agent.disclosure);
  });

  it("blocks live sales when any placeholder remains, and accepts valid store URLs", () => {
    expect(buyState(CHECKOUT).noindex).toBe(false);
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
    expect(storeProblem({ ...STORES[0]!, url: "https://evil.example/us/app/webseidon-app/id123" })).toMatch(/Mac App Store/);
    expect(storeProblem({ ...STORES[1]!, url: "https://apps.microsoft.com/detail/bad" })).toMatch(/Microsoft Store/);
    expect(storeProblem({ ...STORES[1]!, url: "https://apps.microsoft.com/detail/9ABCDEFGHJKL?hl=en-us" })).toMatch(/Microsoft Store/);
  });

  it("keeps META_DESCRIPTION concise (50 to 160 chars) and AI_HOST_GROUPS synced", () => {
    expect(META_DESCRIPTION.length).toBeGreaterThanOrEqual(50);
    expect(META_DESCRIPTION.length).toBeLessThanOrEqual(160);
    expect(AI_HOST_GROUPS.flatMap((g) => g.hosts)).toEqual([...AI_APPS]);
    expect(HOST_ARCHITECTURE.summary).toContain("Hermes, OpenCode, Zed");
    expect(HOST_ARCHITECTURE.summary).toContain("Devin");
  });
});
