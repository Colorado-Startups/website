import { describe, expect, it } from "vitest";

import {
  AI_APPS,
  AI_HOST_GROUPS,
  buyState,
  GAMEIA_DISCLOSURE,
  HOST_ARCHITECTURE,
  isPlaceholder,
  META_DESCRIPTION,
  storeProblem,
  STORES,
} from "../../../src/lib/gameia-app/gameia-app";
import { SOURCE_CHARACTERS } from "../../agents-source";

const GOOD_LINKS = {
  mac: "https://apps.apple.com/us/app/gameia-app/id1234567890?mt=12",
  windows: "https://apps.microsoft.com/detail/9NBLGGH5L9XT",
} as const;

describe("/gameia-app/ config", () => {
  it("allows closed mode with empty store URLs and requires real links when live", () => {
    const closed = buyState({ mode: "closed" });
    expect(closed.noindex).toBe(true);
    expect(closed.options.every((o) => o.store === null)).toBe(true);
    expect(STORES.every(isPlaceholder)).toBe(true);

    expect(() => buyState({ mode: "live" }, STORES)).toThrow(/still a placeholder/);

    const live = buyState(
      { mode: "live" },
      STORES.map((s) => ({ ...s, url: GOOD_LINKS[s.os] })),
    );
    expect(live.noindex).toBe(false);
    expect(live.options[0]?.store?.href).toBe(GOOD_LINKS.mac);
    expect(live.options[1]?.store?.href).toBe(GOOD_LINKS.windows);
    expect(live.note).toContain("inside Colympus");
  });

  it("validates Mac App Store and Microsoft Store link formats strictly", () => {
    expect(storeProblem({ ...STORES[0]!, url: GOOD_LINKS.mac })).toBeNull();
    expect(storeProblem({ ...STORES[1]!, url: GOOD_LINKS.windows })).toBeNull();
    expect(storeProblem({ ...STORES[0]!, url: "https://evil.example/us/app/gameia-app/id123" })).toMatch(/Mac App Store/);
    expect(storeProblem({ ...STORES[1]!, url: "https://apps.microsoft.com/detail/bad" })).toMatch(/Microsoft Store/);
  });

  it("leads with Hermes, OpenCode, and Devin", () => {
    expect(AI_APPS.slice(0, 3)).toEqual(["Hermes", "OpenCode", "Devin"]);
  });

  it("keeps META_DESCRIPTION concise (50 to 160 chars) and AI_HOST_GROUPS synced without pricing", () => {
    expect(META_DESCRIPTION.length).toBeGreaterThanOrEqual(50);
    expect(META_DESCRIPTION.length).toBeLessThanOrEqual(160);
    expect(META_DESCRIPTION).not.toMatch(/\$99\.99|\$499\.99|\$99 once/);
    expect(AI_HOST_GROUPS.flatMap((g) => g.hosts)).toEqual([...AI_APPS]);
    expect(HOST_ARCHITECTURE.summary).toContain("Hermes, OpenCode, Devin");
  });

  it("copies Gameia's disclosure word for word from brand.json", () => {
    const gameia = SOURCE_CHARACTERS.find((c) => c.name === "Gameia");
    expect(gameia).toBeDefined();
    expect(GAMEIA_DISCLOSURE).toBe(gameia!.disclosure);
  });
});
