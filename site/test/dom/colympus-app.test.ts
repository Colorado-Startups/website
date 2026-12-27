import { describe, expect, it } from "vitest";

import {
  BYOK_PROVIDERS,
  COLYMPUS_DISCLOSURE,
  COLYMPUS_LINUX_RELEASE,
  PQ_AUTH_REPO,
  PRICING,
  STORE_NOTES,
} from "../../src/lib/colympus/colympus";
import { axeViolations } from "./l9/axe";
import { readDist, sitemapPaths } from "./pages";

const source = readDist("colympus/app/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("/colympus/app/ DOM (Technical Guide)", () => {
  it("renders switcher, architecture diagram, store unlocks, model lanes, Wax Seal, Hermes Desktop MIT/MCP setup, and axe", async () => {
    expect(text(main.querySelector("h1"))).toBe("Colympus App Guide");
    expect(page.querySelector("meta[name='robots']")?.getAttribute("content") ?? "").not.toMatch(/noindex/i);
    expect(sitemapPaths()).toContain("/colympus/app/");

    // Shared 2-tab switcher with App Guide active.
    const switcher = main.querySelector("[data-colympus-switcher]");
    expect(switcher).not.toBeNull();
    expect(switcher!.querySelector("a[href='/colympus/app/']")?.getAttribute("aria-current")).toBe("page");
    expect(switcher!.querySelector("a[href='/colympus/']")).not.toBeNull();

    // Architecture SVG + AI disclosure.
    expect(main.querySelector("[data-colympus-arch][role='img']")).not.toBeNull();
    expect(text(main.querySelector("[data-disclosure]"))).toBe(COLYMPUS_DISCLOSURE);

    // Purchase-ready store slots stay closed until approved.
    expect(main.querySelector("[data-buy]")?.getAttribute("data-buy")).toBe("closed");
    expect([...main.querySelectorAll<HTMLElement>("[data-stores] > li")].map((li) => li.dataset.os)).toEqual([
      "mac",
      "windows",
    ]);
    expect(main.querySelectorAll("[data-store]").length).toBe(0);
    expect(text(main)).toContain(STORE_NOTES[0]);

    const fullText = text(main);
    for (const term of [
      PRICING.download,
      PRICING.teammateIap,
      PRICING.fullTeamPack,
      "StoreKit 2",
      "StoreContext",
      "AlwaysUnlocked",
      "Restore Purchases",
      "v1.2.0",
      "Cloudflare",
      "Ollama",
      "127.0.0.1",
      "Keychain",
      "Credential Locker",
      "Wax Seal",
      "approve-*",
      "SHA-256",
      "Hermes Desktop",
      "MIT",
      "MCP",
      "Only you see your data.",
      "No one but you sees your data.",
      "post-quantum-encrypted-logins",
      "ML-DSA-65",
      "ML-KEM-768",
    ]) {
      expect(fullText, term).toContain(term);
    }

    for (const provider of BYOK_PROVIDERS) {
      expect(fullText, provider).toContain(provider);
    }

    // Links to /colympus/, /connect/, /support/, privacy, and Linux release.
    const hrefs = [...main.querySelectorAll("a[href]")].map((a) => a.getAttribute("href") ?? "");
    for (const target of ["/colympus/", "/connect/", "/support/", "/privacy/#colympus-desktop-app", COLYMPUS_LINUX_RELEASE, PQ_AUTH_REPO]) {
      expect(hrefs, target).toContain(target);
    }

    // Heading outline without skips.
    const levels = [...main.querySelectorAll("h1, h2, h3, h4")].map((h) => Number(h.tagName[1]));
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i += 1) {
      expect(levels[i]! - levels[i - 1]!, `h${levels[i]} after h${levels[i - 1]}`).toBeLessThanOrEqual(1);
    }

    // Brand v5 ink floor and copy hygiene.
    expect(source).not.toMatch(/#000(?:000)?\b|prefers-color-scheme\s*:\s*dark/i);
    expect(fullText).not.toMatch(/\u2014|\s\u2013\s/);
    expect(fullText).not.toMatch(/non-PRC|\b19\s+.*hosts|13\+|14 AI apps/i);

    expect(await axeViolations(page.documentElement.outerHTML)).toEqual([]);
  });
});
