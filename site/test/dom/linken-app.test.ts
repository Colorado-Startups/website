// /linken-app/ over the built site (run `npm run build` first; test:content
// does). Checks the Mac App Store + Microsoft Store ($99.99 inside Colympus) model, $0 free
// open-source Linux source path, 13+ verified AI desktop hosts, 3 Adventures,
// 4-Step Setup Quest Wizard, brand hygiene, disclosure, and axe a11y.
import { describe, expect, it } from "vitest";

import {
  ADVENTURES,
  AI_APPS,
  buyState,
  CHECKOUT,
  HOST_ARCHITECTURE,
  INSTALL_STEPS,
  LINKEN_LINUX_SOURCE,
  LINKEN_SETUP,
  linkenAgent,
  LINUX_INSTALL_STEPS,
  NEEDS,
  OWN_ACCOUNT,
  SETUP_QUESTS,
  STORE_NOTES,
} from "../../src/lib/linken-app/linken-app";
import { axeViolations } from "./l9/axe";
import { readDist, sitemapPaths } from "./pages";

const source = readDist("linken-app/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const buy = buyState(CHECKOUT);

describe("/linken-app/", () => {
  it("is titled Linken App and says nothing posts until you click Publish", () => {
    expect(text(main.querySelector("h1"))).toBe("Linken App");
    expect(text(main)).toContain("Nothing posts until you click Publish.");
  });

  it("says near the top that the buyer's data stays theirs", () => {
    const own = main.querySelector("[data-own-account]");
    expect(own?.closest("section")?.id).toBe("");
    expect(text(own?.querySelector("h2"))).toBe(OWN_ACCOUNT.title);
    expect(text(own?.querySelector("p"))).toBe(OWN_ACCOUNT.note);
  });

  it("shows Mac/Windows ($99.99 inside Colympus), verified $0 Linux source, 13+ verified AI desktop hosts, and data-sovereignty guardrail", () => {
    expect(text(main.querySelector(".lede"))).toContain("unlocked inside Colympus for Mac and Windows ($99.99 once, or $499.99 Full Team Pack)");
    expect(text(main.querySelector(".lede"))).toContain("verified $0 open-source Linux source on GitHub");
    const apps = text(main.querySelector("[data-apps]"));
    for (const app of AI_APPS) expect(apps).toContain(app);
    expect(apps).toContain(HOST_ARCHITECTURE.summary);
    expect(text(main.querySelector("[data-sovereignty]"))).toBe(HOST_ARCHITECTURE.guardrail);
    expect([...main.querySelectorAll("[data-hosts] > li")].map(text)).toEqual([...AI_APPS]);
  });

  it("shows the 3 Adventures and 4-Step Setup Quest Wizard", () => {
    expect([...main.querySelectorAll("[data-adventures] tbody tr th")].map(text)).toEqual(
      ADVENTURES.map((a) => a.name),
    );
    expect([...main.querySelectorAll("[data-quests] tbody tr td:nth-child(2)")].map(text)).toEqual(
      SETUP_QUESTS.map((q) => q.title),
    );
  });

  it("shows the needs table, one row per need", () => {
    const rows = [...main.querySelectorAll("[data-needs] tbody tr")];
    expect(rows.map((r) => text(r.querySelector("th")))).toEqual(
      NEEDS.map((n) => (n.link ? `${n.what} ${n.link}` : n.what)),
    );
  });

  it("leads with three steps and renders Buy, Adventures & Quests, Get ready, Install, and Prefer free", () => {
    const steps = [...main.querySelectorAll<HTMLAnchorElement>("[data-steps] a")].map((a) => a.getAttribute("href"));
    expect(steps).toEqual(["#buy", "#get-ready", "#install"]);
    const sections = [...main.querySelectorAll("section[id]")].map((s) => [s.id, text(s.querySelector("h2"))]);
    expect(sections).toEqual([
      ["buy", "1. Buy"],
      ["adventures", "Three Adventures & 4-Step Setup Quests"],
      ["get-ready", "2. Get ready"],
      ["install", "3. Install"],
      ["free", "Prefer free?"],
    ]);
  });

  it("carries Linken's disclosure word for word", () => {
    expect(text(main.querySelector("[data-disclosure]"))).toBe(linkenAgent().disclosure);
  });

  it("shows the Buy panel for Mac App Store and Microsoft Store with zero Stripe or Flathub", () => {
    const panel = main.querySelector<HTMLElement>("[data-buy]")!;
    expect(panel.dataset.buy).toBe(CHECKOUT.mode);
    const rows = [...panel.querySelectorAll<HTMLElement>("[data-stores] > li")];
    expect(rows.map((r) => r.dataset.os)).toEqual(buy.options.map((o) => o.os));
    for (const [i, o] of buy.options.entries()) {
      const row = rows[i]!;
      expect(text(row)).toContain(o.how);
      expect(row.querySelector(`[data-store]`)?.getAttribute("href") ?? null).toBe(o.store?.href ?? null);
    }
    expect(panel.querySelector("[data-checkout]")).toBeNull();
    expect(text(panel.querySelector("[data-buy-note]"))).toBe(buy.note);
    expect([...panel.querySelectorAll("[data-store-note]")].map(text)).toEqual([...STORE_NOTES]);
  });

  it("labels and links separate Store App and Linux OSS install paths ending with linken_status", () => {
    expect(text(main.querySelector('[data-install-heading="store"]'))).toBe("Unlock inside Colympus on Mac & Windows ($99.99)");
    expect(text(main.querySelector('[data-install-heading="linux"]'))).toBe("Build Linux from Source ($0, Apache-2.0)");
    const storeSteps = [...main.querySelectorAll('[data-install-list="store"] > li')];
    expect(storeSteps).toHaveLength(INSTALL_STEPS.length);
    expect(storeSteps.map((s) => text(s.querySelector("h4")))).toEqual(INSTALL_STEPS.map((s) => s.title));
    expect(text(storeSteps.at(-1))).toContain("Call linken_status");
    expect(text(main.querySelector("[data-store-renewal]"))).toContain("1-Click PKCE");

    const linuxSteps = [...main.querySelectorAll('[data-install-list="linux"] > li')];
    expect(linuxSteps).toHaveLength(LINUX_INSTALL_STEPS.length);
    expect(linuxSteps.map((s) => text(s.querySelector("h4")))).toEqual(LINUX_INSTALL_STEPS.map((s) => s.title));
    expect(text(linuxSteps[0])).toContain("No packaged Linux installer is offered.");
    expect(text(linuxSteps.at(-1))).toContain("Call linken_status");
    const linuxLinks = main.querySelector("[data-linux-links]")!;
    expect(linuxLinks.querySelector(`a[href="${LINKEN_LINUX_SOURCE}"]`)).not.toBeNull();
    expect(linuxLinks.querySelector(`a[href="${LINKEN_SETUP}"]`)).not.toBeNull();
  });

  it("routes Linux CTAs to source and avoids installer-ready release copy", () => {
    const sourceLinks = [...main.querySelectorAll<HTMLAnchorElement>(`a[href="${LINKEN_LINUX_SOURCE}"]`)];
    expect(sourceLinks.length).toBeGreaterThan(0);
    expect(sourceLinks.map(text)).toContain("Linux source ($0)");
    if (buy.pending) {
      const freeJumps = [...main.querySelectorAll<HTMLAnchorElement>('a[href="#free"]')];
      expect(freeJumps.map(text)).toContain("Linux source ($0)");
    }
    expect(text(main.querySelector(`section#free a[href="${LINKEN_LINUX_SOURCE}"]`))).toBe("Linux source ($0)");
    const fullText = text(main);
    expect(fullText).toContain("No packaged Linux installer is offered.");
    expect(fullText).not.toMatch(/Download Linux latest|Linux latest \(\$0\)|latest Linux release|Linux downloads|Open-Source Release/);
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

  it("leads with Unlock inside Colympus in hero and buy panel", () => {
    expect(text(main.querySelector("[data-colympus-cta] a.btn--gold[href='/colympus/']"))).toBe("Unlock inside Colympus");
    expect(text(main.querySelector("[data-colympus-buy] a.btn--gold[href='/colympus/']"))).toBe("Unlock inside Colympus");
    expect(text(main.querySelector("#buy"))).toContain("$99.99");
    expect(text(main.querySelector("#buy"))).not.toContain("$99 once");
    expect(text(main)).not.toMatch(/sample mode/i);
  });

  it("passes axe (structure and ARIA)", async () => {
    expect(await axeViolations(source)).toEqual([]);
  });
});
