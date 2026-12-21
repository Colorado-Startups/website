import { describe, expect, it } from "vitest";

import {
  AI_APPS,
  buyState,
  CHECKOUT,
  COMPARE,
  DUAL_PILLARS,
  INSTALL_STEPS,
  LEADERBEARD_DISCLOSURE,
  NEEDS,
  OWN_ACCOUNT,
  STORE_NOTES,
  STORES,
} from "../../src/lib/leaderbeard-app/leaderbeard-app";
import { axeViolations } from "./l9/axe";
import { readDist, sitemapPaths } from "./pages";

const source = readDist("leaderbeard-app/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const buy = buyState(CHECKOUT);

describe("/leaderbeard-app/ DOM", () => {
  it("renders title, store-only rows, dual pillars, tables, disclosure, and keeps page noindex while closed", async () => {
    expect(text(main.querySelector("h1"))).toBe("Leaderbeard App");
    expect(text(main)).toContain("Nothing deploys until you click Approve.");
    expect(text(main.querySelector("[data-own-account] h2"))).toBe(OWN_ACCOUNT.title);
    expect(text(main.querySelector("[data-own-account] p"))).toBe(OWN_ACCOUNT.note);
    expect(text(main.querySelector("[data-disclosure]"))).toBe(LEADERBEARD_DISCLOSURE);

    for (const app of AI_APPS) expect(text(main.querySelector("[data-apps]"))).toContain(app);
    expect(text(main.querySelector("[data-apps]"))).toContain("and any Streamable HTTP MCP client");
    expect([...main.querySelectorAll<HTMLElement>("[data-stores] > li")].map((r) => r.dataset.os)).toEqual(
      STORES.map((s) => s.os),
    );
    expect([...main.querySelectorAll("[data-pillars] tbody tr th")].map((th) => text(th))).toEqual(
      DUAL_PILLARS.map((p) => p.pillar),
    );
    expect([...main.querySelectorAll("[data-needs] tbody tr th")].map((th) => text(th))).toEqual(
      NEEDS.map((n) => n.what),
    );
    expect([...main.querySelectorAll("[data-compare] tbody tr th")].map((th) => text(th))).toEqual(
      COMPARE.map((r) => r.row),
    );
    expect([...main.querySelectorAll("[data-install] > li h3")].map((h) => text(h))).toEqual(
      INSTALL_STEPS.map((s) => s.title),
    );
    expect(text(main)).toContain(STORE_NOTES[0]);
    expect(text(main.querySelector("#free"))).toContain("Apache-2.0");
    expect(text(main.querySelector("#free"))).toContain("Linux");

    if (buy.noindex) {
      expect(page.querySelector("meta[name='robots']")?.getAttribute("content")).toBe("noindex");
      expect(main.querySelectorAll("[data-store], [data-checkout]").length).toBe(0);
      expect(sitemapPaths()).not.toContain("/leaderbeard-app/");
    }

    const fullText = text(main);
    expect(fullText).not.toMatch(/`\/mcp`/);
    expect(fullText).not.toMatch(/\b(Flathub|Stripe|SFTP|Cursor|ChatGPT|OpenAI|GPT|Bard|Grok|xAI|Meta AI)\b/i);
    expect(fullText).not.toMatch(/\u2014|\s\u2013\s/);

    for (const a of main.querySelectorAll<HTMLAnchorElement>("a[href]")) {
      const href = a.getAttribute("href") ?? "";
      expect(href).toMatch(/^(#|\/|https:\/\/github\.com\/Colorado-Startups\/leaderbeard|https:\/\/apps\.microsoft\.com\/detail\/|https:\/\/apps\.apple\.com\/)/);
    }

    expect(text(main.querySelector("[data-colympus-cta] a.btn--gold[href='/colympus/']"))).toBe("Unlock inside Colympus");
    expect(text(main.querySelector("[data-colympus-buy] a.btn--gold[href='/colympus/']"))).toBe("Unlock inside Colympus");
    expect(text(main.querySelector("#buy"))).toContain("$99.99");
    expect(text(main.querySelector("#buy"))).not.toContain("$99 once");
    expect(fullText).not.toMatch(/sample mode/i);
    expect(await axeViolations(page.documentElement.outerHTML)).toEqual([]);
  });
});
