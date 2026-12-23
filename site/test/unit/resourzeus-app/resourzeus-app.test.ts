import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import YAML from "yaml";

import {
  AI_APPS,
  AI_HOST_GROUPS,
  buyState,
  HOST_ARCHITECTURE,
  isPlaceholder,
  META_DESCRIPTION,
  storeProblem,
  STORES,
} from "../../../src/lib/resourzeus-app/resourzeus-app";

const ALLOW_LIST = YAML.parse(
  readFileSync(path.resolve(__dirname, "../../../../01_doctrine/ai_recommend.yaml"), "utf8"),
) as { never_offer: string[] };

const GOOD_LINKS = {
  mac: "https://apps.apple.com/us/app/resourzeus-app/id1234567890?mt=12",
  windows: "https://apps.microsoft.com/detail/9NBLGGH5L9XT",
} as const;

describe("/resourzeus-app/ config", () => {
  it("allows closed mode with empty Mac URL, validates Microsoft Store ID 9NC58FVRGBF2, and requires real links when live", () => {
    const closed = buyState({ mode: "closed" });
    expect(closed.noindex).toBe(true);
    expect(closed.options.every((o) => o.store === null)).toBe(true);
    expect(isPlaceholder(STORES[0]!)).toBe(true);
    expect(isPlaceholder(STORES[1]!)).toBe(false);
    expect(STORES[1]!.url).toBe("https://apps.microsoft.com/detail/9NC58FVRGBF2");
    expect(storeProblem(STORES[1]!)).toBeNull();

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
    expect(storeProblem({ ...STORES[0]!, url: "https://evil.example/us/app/resourzeus-app/id123" })).toMatch(/Mac App Store/);
    expect(storeProblem({ ...STORES[1]!, url: "https://apps.microsoft.com/detail/bad" })).toMatch(/Microsoft Store/);
  });

  it("leads with Hermes, OpenCode, and Devin and excludes banned AI clients", () => {
    expect(AI_APPS.slice(0, 3)).toEqual(["Hermes", "OpenCode", "Devin"]);
    for (const banned of ALLOW_LIST.never_offer) {
      expect((AI_APPS as readonly string[]).map((a) => a.toLowerCase()).includes(banned.toLowerCase())).toBe(false);
    }
  });

  it("keeps META_DESCRIPTION concise (50 to 160 chars) and AI_HOST_GROUPS synced without pricing", () => {
    expect(META_DESCRIPTION.length).toBeGreaterThanOrEqual(50);
    expect(META_DESCRIPTION.length).toBeLessThanOrEqual(160);
    expect(META_DESCRIPTION).not.toMatch(/\$99\.99|\$499\.99/);
    expect(AI_HOST_GROUPS.flatMap((g) => g.hosts)).toEqual([...AI_APPS]);
    expect(HOST_ARCHITECTURE.summary).toContain("Hermes, OpenCode, Devin");
  });
});
