import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { WEBSITE_ART_CREDITS } from "../../../src/lib/brand-credits";
import {
  buyState,
  CAPABILITIES,
  CHECKOUT,
  IAP_TIERS,
  PRICING,
  storeProblem,
  STORES,
  TEAMMATES,
  teammatePortrait,
} from "../../../src/lib/colympus/colympus";

const repo = path.resolve(__dirname, "../../../..");
const mac = STORES.find((s) => s.os === "mac")!;
const windows = STORES.find((s) => s.os === "windows")!;
const LIVE_STORES = [
  { ...mac, url: "https://apps.apple.com/us/app/colympus/id1234567890?mt=12" },
  { ...windows, url: "https://apps.microsoft.com/detail/9P0COLYMPUS1" },
];

describe("/colympus/ config", () => {
  it("keeps checkout closed until store listings are approved", () => {
    expect(CHECKOUT.mode).toBe("closed");
    const state = buyState(CHECKOUT, STORES);
    expect(state.pending).toBe("In store review");
    expect(state.options.map((o) => o.os)).toEqual(["mac", "windows"]);
    expect(state.options.every((o) => o.store === null)).toBe(true);
  });

  it("validates Mac App Store and Microsoft Store URLs strictly", () => {
    expect(storeProblem(mac)).toBeNull();
    expect(storeProblem(windows)).toBeNull();
    expect(storeProblem(LIVE_STORES[0]!)).toBeNull();
    expect(storeProblem(LIVE_STORES[1]!)).toBeNull();
    expect(storeProblem({ ...mac, url: "http://apps.apple.com/us/app/colympus/id1234567890" })).toMatch(/Mac App Store/);
    expect(storeProblem({ ...mac, url: "https://evil.example/us/app/colympus/id1234567890" })).toMatch(/Mac App Store/);
    expect(storeProblem({ ...windows, url: "https://apps.microsoft.com/detail/short" })).toMatch(/Microsoft Store/);
    expect(storeProblem({ ...windows, url: "https://apps.microsoft.com/detail/9P0COLYMPUS1?hl=en-us" })).toMatch(/Microsoft Store/);
  });

  it("supports partial-live and full-live store states and rejects live mode with no links", () => {
    expect(() => buyState({ mode: "live" }, STORES)).toThrow(/at least one store link/);

    const partial = buyState({ mode: "live" }, [LIVE_STORES[0]!, windows]);
    expect(partial.pending).toBeNull();
    expect(partial.options[0]!.store?.href).toBe(LIVE_STORES[0]!.url);
    expect(partial.options[1]!.store).toBeNull();
    expect(partial.options[1]!.comingSoon).toBe("In store review");
    expect(partial.note).toMatch(/Mac App Store is live/);

    const full = buyState({ mode: "live" }, LIVE_STORES);
    expect(full.pending).toBeNull();
    expect(full.options.every((o) => o.store !== null && o.comingSoon === null)).toBe(true);
  });

  it("defines pricing tiers for $0 download, $99.99 teammate, and $499.99 Full Team Pack", () => {
    expect(PRICING).toEqual({ download: "$0", teammateIap: "$99.99", fullTeamPack: "$499.99" });
    expect(IAP_TIERS.map((t) => t.price)).toEqual(["$0", "$99.99", "$499.99", "$0"]);
  });

  it("lists all 10 teammates with canonical /art/avatars/*.png portraits on disk and valid appPage files", () => {
    expect(TEAMMATES).toHaveLength(10);
    const appPages = TEAMMATES.filter((t) => t.appPage !== null);
    expect(appPages).toHaveLength(10);

    for (const t of TEAMMATES) {
      const pic = teammatePortrait(t);
      expect(pic.alt).toContain("AI agent");
      expect(pic.src).toBe(`/art/avatars/${t.slug}.png`);
      expect(pic.srcset).toBe(`/art/avatars/${t.slug}-128.webp 128w, /art/avatars/${t.slug}-256.webp 256w, /art/avatars/${t.slug}.png 512w`);
      expect(existsSync(path.join(repo, "site/public/art/avatars", `${t.slug}.png`)), `${t.slug}.png`).toBe(true);
      expect(existsSync(path.join(repo, "site/public/art/avatars", `${t.slug}-128.webp`)), `${t.slug}-128.webp`).toBe(true);
      expect(existsSync(path.join(repo, "site/public/art/avatars", `${t.slug}-256.webp`)), `${t.slug}-256.webp`).toBe(true);
      if (t.appPage) {
        const slug = t.appPage.replace(/^\/|\/$/g, "");
        expect(existsSync(path.join(repo, "site/src/pages", `${slug}.astro`)), t.appPage).toBe(true);
      }
    }
  });

  it("embeds IPTC AI-made provenance in Leaderbeard portraits and lists leaderbeard in credits", () => {
    for (const file of ["leaderbeard.jpg", "leaderbeard-1280.webp", "leaderbeard-720.webp"]) {
      const raw = readFileSync(path.join(repo, "site/public/art/brand", file));
      expect(raw.includes("trainedAlgorithmicMedia"), file).toBe(true);
      expect(raw.includes("Gemini Image Generation (Google)"), file).toBe(true);
    }
    const credited = WEBSITE_ART_CREDITS.flatMap((w) => w.names);
    expect(credited).toContain("leaderbeard");
  });

  it("uses plain founder-facing Open State capability copy with no hardcoded host count", () => {
    const openState = CAPABILITIES[1];
    expect(openState.name).toBe("Colorado, the Open State");
    for (const phrase of ["open-weight model on Cloudflare", "Hermes", "OpenCode", "Devin", "Only you see your data."]) {
      expect(openState.detail, phrase).toContain(phrase);
    }
    for (const cap of CAPABILITIES) {
      expect(cap.detail, cap.name).not.toMatch(/non-PRC|\b19\s+.*hosts/i);
    }
  });
});
