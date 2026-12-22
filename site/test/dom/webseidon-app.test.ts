import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  AI_APPS,
  buyState,
  CHECKOUT,
  HIGHLIGHTS,
  HOST_ARCHITECTURE,
  INSTALL_STEPS,
  META_DESCRIPTION,
  NEEDS,
  OWN_ACCOUNT,
  PRICING_TIERS,
  STORE_NOTES,
  STORES,
  WEBSEIDON_DISCLOSURE,
} from "../../src/lib/webseidon-app/webseidon-app";
import { axeViolations } from "./l9/axe";
import { DIST_DIR, readDist, sitemapPaths } from "./pages";

const source = readDist("webseidon-app/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const buy = buyState(CHECKOUT);

describe("/webseidon-app/ DOM", () => {
  it("renders flagship template, approval mockup, OG card, 140 to 155 char description, disclosure, and axe", async () => {
    expect(text(main.querySelector("h1"))).toBe("Webseidon App");
    expect(text(main)).toContain("Nothing deploys until you click Approve.");
    const heroWords = text(main.querySelector(".lp-hero__copy")).split(/\s+/).filter(Boolean).length;
    expect(heroWords).toBeLessThanOrEqual(85);

    const approval = main.querySelector(".lp-approval");
    expect(approval?.querySelector("svg[role='img']")).not.toBeNull();
    const img = approval?.querySelector("img");
    expect(img?.getAttribute("src")).toBe("/art/avatars/webseidon.png");
    expect(img?.getAttribute("alt")).toContain("AI agent");

    const own = main.querySelector("[data-own-account]");
    expect(text(own)).toContain(OWN_ACCOUNT.title);
    expect(text(own)).toContain(OWN_ACCOUNT.note);
    expect(text(main.querySelector("[data-disclosure]"))).toBe(WEBSEIDON_DISCLOSURE);

    expect([...main.querySelectorAll("[data-capabilities] h3")].map(text)).toEqual(HIGHLIGHTS.map((h) => h.name));
    expect([...main.querySelectorAll("[data-install] h3")].map(text)).toEqual(INSTALL_STEPS.map((s) => s.title));
    expect([...main.querySelectorAll("[data-needs] li strong")].map(text)).toEqual(NEEDS.map((n) => n.what));

    expect(text(main.querySelector("[data-apps]"))).toBe(HOST_ARCHITECTURE.summary);
    expect(text(main.querySelector("[data-sovereignty]"))).toBe(HOST_ARCHITECTURE.guardrail);
    expect([...main.querySelectorAll("[data-host-group] > li")].map(text).sort()).toEqual([...AI_APPS].sort());

    const desc = page.querySelector('meta[name="description"]')?.getAttribute("content") ?? "";
    const ogDesc = page.querySelector('meta[property="og:description"]')?.getAttribute("content") ?? "";
    const ogImg = page.querySelector('meta[property="og:image"]')?.getAttribute("content") ?? "";
    expect(desc).toBe(META_DESCRIPTION);
    expect(ogDesc).toBe(META_DESCRIPTION);
    expect(desc.length).toBeGreaterThanOrEqual(140);
    expect(desc.length).toBeLessThanOrEqual(155);
    expect(new URL(ogImg).pathname).toBe("/og/webseidon-app.jpg");
    expect(existsSync(path.join(DIST_DIR, "og/webseidon-app.jpg"))).toBe(true);

    const buySection = main.querySelector<HTMLElement>("[data-buy]")!;
    expect(buySection.dataset.buy).toBe(CHECKOUT.mode);
    expect([...buySection.querySelectorAll("[data-tier]")].map((el) => el.getAttribute("data-tier"))).toEqual(
      PRICING_TIERS.map((t) => t.id),
    );
    expect([...buySection.querySelectorAll<HTMLElement>("[data-stores] > li")].map((r) => r.dataset.os)).toEqual(
      STORES.map((s) => s.os),
    );
    expect(text(buySection.querySelector("[data-buy-note]"))).toBe(buy.note);
    expect([...buySection.querySelectorAll("[data-store-note]")].map(text)).toEqual([...STORE_NOTES]);

    if (buy.noindex) {
      expect(page.querySelector("meta[name='robots']")?.getAttribute("content")).toBe("noindex");
      expect(main.querySelectorAll("[data-store], [data-checkout]").length).toBe(0);
      expect(sitemapPaths()).not.toContain("/webseidon-app/");
    }

    const fullText = text(main);
    expect(fullText).not.toMatch(/`\/mcp`/);
    expect(fullText).not.toMatch(/\b(Flathub|Stripe|SFTP|Cursor|ChatGPT|OpenAI|GPT|Bard|Grok|xAI|Meta AI)\b/i);
    expect(fullText).not.toMatch(/\u2014|\s\u2013\s/);
    expect(text(main.querySelector("[data-stores]"))).not.toMatch(/\bLinux\b/);
    expect(text(main.querySelector("#free"))).toContain("Linux");

    for (const a of main.querySelectorAll<HTMLAnchorElement>("a[href]")) {
      const href = a.getAttribute("href") ?? "";
      expect(href).toMatch(/^(#|\/|https:\/\/github\.com\/Colorado-Startups\/webseidon(\/|$)|https:\/\/webseidon-game\.coloradostartups\.workers\.dev(\/|$))/);
    }

    expect(text(main.querySelector("[data-colympus-cta] a.btn--gold[href='/colympus/']"))).toBe("Unlock inside Colympus");
    expect(text(main.querySelector("[data-colympus-buy] a.btn--gold[href='/colympus/']"))).toBe("Unlock inside Colympus");
    expect(text(main.querySelector("#buy"))).toContain("$99.99");
    expect(text(main.querySelector("#buy"))).not.toContain("$99 once");
    expect(fullText).not.toMatch(/sample mode/i);

    const levels = [...main.querySelectorAll("h1, h2, h3, h4")].map((h) => Number(h.tagName[1]));
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i += 1) expect(levels[i]! - levels[i - 1]!).toBeLessThanOrEqual(1);

    expect(await axeViolations(source)).toEqual([]);
  });
});
