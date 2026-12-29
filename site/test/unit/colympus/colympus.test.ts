import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { REGION_IDS } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { brandArtUrl } from "../../../src/components/art/art-assets";
import { REGION_BRAND_STEM } from "../../../src/components/art/keepers";
import { WEBSITE_ART_CREDITS } from "../../../src/lib/brand-credits";
import {
  AI_RUNTIME_LANES,
  buyState,
  CAPABILITIES,
  CHECKOUT,
  COLYMPUS_HANDOFFS,
  COLYMPUS_LINUX_RELEASE,
  COLYMPUS_PILLARS,
  COLYMPUS_REGION_LORE,
  IAP_TIERS,
  MCP_SETUP_STEPS,
  PQ_AUTH_REPO,
  PRICING,
  SECURITY_CONTROLS,
  STORE_CHANNELS,
  storeProblem,
  STORES,
  TEAMMATE_TRACKS,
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
      expect(pic.alt).toContain("Hero Agent");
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

  it("assigns every teammate to a valid populated track and defines 3 pillars", () => {
    const validTracks = new Set(TEAMMATE_TRACKS.filter((t) => t.id !== "all").map((t) => t.id));
    expect(validTracks).toEqual(new Set(["community", "growth", "build"]));
    for (const t of TEAMMATES) {
      expect(validTracks.has(t.track), t.slug).toBe(true);
    }
    for (const track of validTracks) {
      expect(TEAMMATES.filter((t) => t.track === track).length, track).toBeGreaterThan(0);
    }
    expect(COLYMPUS_PILLARS).toHaveLength(3);
  });

  it("covers all 7 REGION_IDS with versioned crest assets on disk", () => {
    expect(COLYMPUS_REGION_LORE.map((r) => r.id).sort()).toEqual([...REGION_IDS].sort());
    for (const r of COLYMPUS_REGION_LORE) {
      expect(r.href).toBe(`/regions/${r.id}/`);
      expect(r.accentVar).toBe(`--c-region-${r.id}`);
      expect(r.crest).toBe(brandArtUrl(`brand/${REGION_BRAND_STEM[r.id]}-512`, 512));
      expect(r.crest).toMatch(/\?v=[0-9a-f]{8}$/);
      expect(existsSync(path.join(repo, "site/public", r.crest.split("?")[0]!.replace(/^\//, ""))), r.crest).toBe(true);
    }
  });

  it("defines 3 cross-character handoff workflows referencing only valid teammate slugs", () => {
    const slugs = new Set(TEAMMATES.map((t) => t.slug));
    expect(COLYMPUS_HANDOFFS).toHaveLength(3);
    for (const h of COLYMPUS_HANDOFFS) {
      expect(h.slugs.length).toBeGreaterThanOrEqual(2);
      for (const slug of h.slugs) {
        expect(slugs.has(slug), `${h.id}:${slug}`).toBe(true);
      }
    }
  });

  it("provides accurate technical guide data with zero em dashes or hardcoded host counts", () => {
    const combined = JSON.stringify([STORE_CHANNELS, AI_RUNTIME_LANES, SECURITY_CONTROLS, MCP_SETUP_STEPS]);
    for (const term of [
      "StoreKit 2",
      "StoreContext",
      "AlwaysUnlocked",
      "127.0.0.1",
      "approve-*",
      "SHA-256",
      "Hermes Desktop",
      "MIT",
      "MCP",
      "Cloudflare",
      "Keychain",
      "Credential Locker",
      "ML-DSA-65",
      "ML-KEM-768",
    ]) {
      expect(combined, term).toContain(term);
    }
    expect(COLYMPUS_LINUX_RELEASE).toMatch(/\/v1\.3\.0$/);
    expect(PQ_AUTH_REPO).toBe("https://github.com/Colorado-Startups/post-quantum-encrypted-logins");
    expect(combined).not.toMatch(/\u2014|\s\u2013\s/);
    expect(combined).not.toMatch(/non-PRC|\b19\s+.*hosts|13\+|14 AI apps/i);
  });

  it("keeps switcher and SVG components free of pure black and dark-mode rules", () => {
    for (const rel of [
      "site/src/components/colympus/ColympusSwitcher.astro",
      "site/src/components/colympus/ColympusEquationSvg.astro",
      "site/src/components/colympus/ColympusArchSvg.astro",
    ]) {
      const raw = readFileSync(path.join(repo, rel), "utf8");
      expect(raw, rel).not.toMatch(/#000(?:000)?\b|prefers-color-scheme\s*:\s*dark/i);
      expect(raw, rel).not.toMatch(/\u2014|\s\u2013\s/);
    }
  });
});
