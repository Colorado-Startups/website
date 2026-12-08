// /linken-app/ over the built site (run `npm run build` first; test:content
// does). The page sells the Linken desktop app for Mac, Windows and Linux,
// with the three AI apps the owner chose. Three steps lead the page and jump
// to Buy, Get ready and Install.
// The Buy panel matches the checkout switch and the store links
// (lib/linken-app/linken-app.ts): one row each for Mac, Windows and Linux, and
// while the sale is not live no store or checkout link, and the page stays
// noindex and out of the sitemap. Linken's disclosure is the brand's, word for
// word. Every link goes to this site, Linken's repo, Claude, a store listing or
// the checkout.
import { describe, expect, it } from "vitest";

import { AI_APPS, buyState, CHECKOUT, INSTALL_STEPS, linkenAgent, NEEDS, OWN_ACCOUNT, STORE_NOTES } from "../../src/lib/linken-app/linken-app";
import { axeViolations } from "./l9/axe";
import { readDist, sitemapPaths } from "./pages";

const source = readDist("linken-app/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const buy = buyState(CHECKOUT);

describe("/linken-app/", () => {
  it("is titled Linken App and says nothing posts until you click", () => {
    expect(text(main.querySelector("h1"))).toBe("Linken App");
    expect(text(main)).toContain("Nothing posts until you click Publish.");
  });

  it("says near the top that the buyer's data stays theirs and we keep only the purchase", () => {
    const own = main.querySelector("[data-own-account]");
    expect(own?.closest("section")?.id).toBe("");
    expect(text(own?.querySelector("h2"))).toBe(OWN_ACCOUNT.title);
    expect(text(own?.querySelector("p"))).toBe(OWN_ACCOUNT.note);
  });

  it("sells a desktop app for Mac, Windows and Linux that works with the three AI apps", () => {
    expect(text(main.querySelector(".lede"))).toContain("desktop app for Mac, Windows and Linux");
    const apps = text(main.querySelector("[data-apps]"));
    for (const app of AI_APPS) expect(apps).toContain(app);
    expect(text(main)).not.toMatch(/Mac installer|Terminal|Keychain/);
  });

  it("shows the brief's needs table, one row per need", () => {
    const rows = [...main.querySelectorAll("[data-needs] tbody tr")];
    expect(rows.map((r) => text(r.querySelector("th")))).toEqual(
      NEEDS.map((n) => (n.link ? `${n.what} ${n.link}` : n.what)),
    );
  });

  it("leads with three steps that jump to Buy, Get ready and Install, in that order", () => {
    const steps = [...main.querySelectorAll<HTMLAnchorElement>("[data-steps] a")].map((a) => a.getAttribute("href"));
    expect(steps).toEqual(["#buy", "#get-ready", "#install"]);
    const sections = [...main.querySelectorAll("section[id]")].map((s) => [s.id, text(s.querySelector("h2"))]);
    expect(sections).toEqual([
      ["buy", "1. Buy"],
      ["get-ready", "2. Get ready"],
      ["install", "3. Install"],
      ["free", "Prefer free?"],
    ]);
  });

  it("carries Linken's disclosure word for word", () => {
    expect(text(main.querySelector("[data-disclosure]"))).toBe(linkenAgent().disclosure);
  });

  it("shows the Buy panel the checkout switch asks for: a row per computer, with its links only once open", () => {
    const panel = main.querySelector<HTMLElement>("[data-buy]")!;
    expect(panel.dataset.buy).toBe(CHECKOUT.mode);
    const rows = [...panel.querySelectorAll<HTMLElement>("[data-stores] > li")];
    expect(rows.map((r) => r.dataset.os)).toEqual(buy.options.map((o) => o.os));
    for (const [i, o] of buy.options.entries()) {
      const row = rows[i]!;
      expect(text(row)).toContain(o.how);
      expect(row.querySelector(`[data-store]`)?.getAttribute("href") ?? null).toBe(o.store?.href ?? null);
      expect(row.querySelector("[data-checkout]")?.getAttribute("href") ?? null).toBe(o.checkout?.href ?? null);
    }
    expect(text(panel.querySelector("[data-buy-note]"))).toBe(buy.note);
    expect([...panel.querySelectorAll("[data-store-note]")].map(text)).toEqual([...STORE_NOTES]);
  });

  it("lists the seven install steps, ending with linken_status", () => {
    const steps = [...main.querySelectorAll("[data-install] > li")];
    expect(steps).toHaveLength(7);
    expect(steps.map((s) => text(s.querySelector("h3")))).toEqual(INSTALL_STEPS.map((s) => s.title));
    expect(text(steps.at(-1))).toContain("Call linken_status");
  });

  it("links only to this site, Linken's repo, Claude, the store listings and the checkout", () => {
    const sale = new Set(buy.options.flatMap((o) => [o.store?.href, o.checkout?.href]).filter((h) => h !== undefined));
    const allowed = (href: string) =>
      href.startsWith("/") ||
      href.startsWith("#") ||
      href.startsWith("https://github.com/Colorado-Startups/linken") ||
      href === "https://claude.ai/download" ||
      sale.has(href);
    const hrefs = [...main.querySelectorAll<HTMLAnchorElement>("a[href]")].map((a) => a.getAttribute("href")!);
    expect(hrefs.filter((h) => !allowed(h))).toEqual([]);
  });

  it("stays out of search and the sitemap until the sale is live", () => {
    const robots = page.querySelector("meta[name='robots']")?.getAttribute("content") ?? null;
    if (buy.noindex) {
      expect(robots).toBe("noindex");
      expect(sitemapPaths()).not.toContain("/linken-app/");
    } else {
      expect(robots).toBeNull();
      expect(sitemapPaths()).toContain("/linken-app/");
    }
  });

  it("passes axe (structure and ARIA)", async () => {
    expect(await axeViolations(source)).toEqual([]);
  });
});
