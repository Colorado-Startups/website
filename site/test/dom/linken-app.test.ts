// /linken-app/ over the built site (run `npm run build` first; test:content
// does). Checks the flagship visual layout, split hero with Publish approval
// mockup and Linken portrait, 3 Adventure cards, 4-Step Setup Quests, 14 AI
// desktop hosts grid, 3 side-by-side pricing cards, dedicated OG card, concise
// LinkedIn meta description, indexability/sitemap, disclosure, and axe a11y.
import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  ADVENTURES,
  AI_APPS,
  buyState,
  CHECKOUT,
  HOST_ARCHITECTURE,
  LINKEN_LINUX_SOURCE,
  LINKEN_SETUP,
  linkenAgent,
  LINUX_INSTALL_STEPS,
  META_DESCRIPTION,
  NEEDS,
  OWN_ACCOUNT,
  PRICING_TIERS,
  SETUP_QUESTS,
  STORE_NOTES,
} from "../../src/lib/linken-app/linken-app";
import { axeViolations } from "./l9/axe";
import { DIST_DIR, readDist, sitemapPaths } from "./pages";

const source = readDist("linken-app/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const buy = buyState(CHECKOUT);

describe("/linken-app/", () => {
  it("is titled Linken App, keeps a concise hero, and says nothing posts until you click Publish", () => {
    expect(text(main.querySelector("h1"))).toBe("Linken App");
    expect(text(main)).toContain("Nothing posts until you click Publish.");
    const heroWords = text(main.querySelector(".lp-hero__copy")).split(/\s+/).filter(Boolean).length;
    expect(heroWords).toBeLessThanOrEqual(85);
  });

  it("pairs the Publish approval preview with the Linken avatar portrait", () => {
    const approval = main.querySelector(".lp-approval");
    expect(approval).not.toBeNull();
    expect(approval?.querySelector("svg[role='img']")).not.toBeNull();
    const img = approval?.querySelector("img");
    expect(img?.getAttribute("src")).toBe("/art/avatars/linken.png");
    expect(img?.getAttribute("alt")).toContain("AI agent");
    expect(text(approval)).toContain("Publish");
    expect(text(approval)).toContain("Cancel");
  });

  it("shows local-first trust callout saying the buyer's data stays theirs", () => {
    const own = main.querySelector("[data-own-account]");
    expect(text(own)).toContain(OWN_ACCOUNT.title);
    expect(text(own)).toContain(OWN_ACCOUNT.note);
  });

  it("shows 14 verified AI desktop hosts consistently with zero 13+ mismatch", () => {
    expect(text(main.querySelector(".lede"))).toContain("14 verified desktop AI hosts");
    expect(text(main.querySelector("[data-apps]"))).toBe(HOST_ARCHITECTURE.summary);
    expect(text(main.querySelector("[data-sovereignty]"))).toBe(HOST_ARCHITECTURE.guardrail);
    const hostCards = [...main.querySelectorAll("[data-host-group] > li")].map(text);
    expect(hostCards).toEqual([...AI_APPS]);
    expect(text(main)).not.toMatch(/13\+/);
  });

  it("renders 3 Adventure cards, 4-Step Setup Quests + Verify, and What you need", () => {
    expect([...main.querySelectorAll("[data-adventures] h3")].map(text)).toEqual(
      ADVENTURES.map((a) => a.name),
    );
    const questTitles = [...main.querySelectorAll("[data-quests] h3")].map(text);
    expect(questTitles).toEqual([...SETUP_QUESTS.map((q) => q.title), "Check status"]);
    expect(text(main.querySelector("[data-quests]"))).toContain("Call linken_status");
    const needTitles = [...main.querySelectorAll("[data-needs] li strong")].map(text);
    expect(needTitles).toEqual(NEEDS.map((n) => n.what));
  });

  it("renders the dedicated 1200x630 Linken OG card and 140 to 155 char description", () => {
    const desc = page.querySelector('meta[name="description"]')?.getAttribute("content") ?? "";
    const ogDesc = page.querySelector('meta[property="og:description"]')?.getAttribute("content") ?? "";
    const ogImg = page.querySelector('meta[property="og:image"]')?.getAttribute("content") ?? "";
    expect(desc).toBe(META_DESCRIPTION);
    expect(ogDesc).toBe(META_DESCRIPTION);
    expect(desc.length).toBeGreaterThanOrEqual(140);
    expect(desc.length).toBeLessThanOrEqual(155);
    expect(new URL(ogImg).pathname).toBe("/og/linken-app.jpg");
    expect(existsSync(path.join(DIST_DIR, "og/linken-app.jpg"))).toBe(true);
  });

  it("is indexable with canonical URL and included in sitemap-0.xml", () => {
    const robots = page.querySelector("meta[name='robots']")?.getAttribute("content") ?? null;
    const canonical = page.querySelector("link[rel='canonical']")?.getAttribute("href") ?? null;
    expect(robots).toBeNull();
    expect(canonical).toBe("https://coloradostartups.org/linken-app/");
    expect(sitemapPaths()).toContain("/linken-app/");
  });

  it("carries Linken's disclosure word for word", () => {
    expect(text(main.querySelector("[data-disclosure]"))).toBe(linkenAgent().disclosure);
  });

  it("shows 3 side-by-side pricing cards and Mac/Windows store status with zero Stripe or Flathub", () => {
    const buySection = main.querySelector<HTMLElement>("[data-buy]")!;
    expect(buySection.dataset.buy).toBe(CHECKOUT.mode);
    expect([...buySection.querySelectorAll("[data-tier]")].map((el) => el.getAttribute("data-tier"))).toEqual(
      PRICING_TIERS.map((t) => t.id),
    );
    const rows = [...buySection.querySelectorAll<HTMLElement>("[data-stores] > li")];
    expect(rows.map((r) => r.dataset.os)).toEqual(buy.options.map((o) => o.os));
    for (const [i, o] of buy.options.entries()) {
      const row = rows[i]!;
      expect(text(row)).toContain(o.how);
      expect(row.querySelector(`[data-store]`)?.getAttribute("href") ?? null).toBe(o.store?.href ?? null);
    }
    expect(text(buySection.querySelector("[data-buy-note]"))).toBe(buy.note);
    expect([...buySection.querySelectorAll("[data-store-note]")].map(text)).toEqual([...STORE_NOTES]);
  });

  it("keeps the separate Linux OSS source path ending with linken_status", () => {
    expect(text(main.querySelector('[data-install-heading="linux"]'))).toBe("Build Linux from Source ($0, Apache-2.0)");
    const linuxSteps = [...main.querySelectorAll('[data-install-list="linux"] > li')];
    expect(linuxSteps).toHaveLength(LINUX_INSTALL_STEPS.length);
    expect(text(linuxSteps[0])).toContain("No packaged Linux installer is offered.");
    expect(text(linuxSteps.at(-1))).toContain("Call linken_status");
    const linuxLinks = main.querySelector("[data-linux-links]")!;
    expect(linuxLinks.querySelector(`a[href="${LINKEN_LINUX_SOURCE}"]`)).not.toBeNull();
    expect(linuxLinks.querySelector(`a[href="${LINKEN_SETUP}"]`)).not.toBeNull();
    expect(text(main.querySelector("[data-store-renewal]"))).toContain("1-Click PKCE");
  });

  it("keeps zero Stripe, Flathub, third-party trademarks, em dashes, or spaced en dashes", () => {
    const fullText = text(main);
    expect(fullText).not.toMatch(/`\/mcp`/);
    expect(fullText).not.toMatch(/\b(Flathub|Stripe|SFTP|Zelda|Ocarina of Time|Hyrule)\b/i);
    expect(fullText).not.toMatch(/\u2014|\s\u2013\s/);
  });

  it("links only to this site, Linken's repo, Claude, and the store listings", () => {
    const sale = new Set(buy.options.map((o) => o.store?.href).filter((h): h is string => Boolean(h)));
    const allowed = (href: string) =>
      href.startsWith("/") ||
      href.startsWith("#") ||
      href.startsWith("https://github.com/Colorado-Startups/linken") ||
      href === "https://claude.ai/download" ||
      sale.has(href);
    const hrefs = [...main.querySelectorAll<HTMLAnchorElement>("a[href]")].map((a) => a.getAttribute("href")!);
    expect(hrefs.filter((h) => !allowed(h))).toEqual([]);
  });

  it("leads with Unlock inside Colympus in hero and pricing cards", () => {
    expect(text(main.querySelector("[data-colympus-cta] a.btn--gold[href='/colympus/']"))).toBe("Unlock inside Colympus");
    expect(text(main.querySelector("[data-colympus-buy] a.btn--gold[href='/colympus/']"))).toBe("Unlock inside Colympus");
    expect(text(main.querySelector("#buy"))).toContain("$99.99");
    expect(text(main.querySelector("#buy"))).not.toContain("$99 once");
  });

  it("orders headings cleanly without skipping a level", () => {
    const levels = [...main.querySelectorAll("h1, h2, h3, h4")].map((h) => Number(h.tagName[1]));
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i += 1) expect(levels[i]! - levels[i - 1]!).toBeLessThanOrEqual(1);
  });

  it("passes axe (structure and ARIA)", async () => {
    expect(await axeViolations(source)).toEqual([]);
  });
});
