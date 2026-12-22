import { describe, expect, it } from "vitest";

import {
  ADVENTURES,
  AI_APPS,
  buyState,
  CALENDRIEL_DISCLOSURE,
  CHECKOUT,
  COMPARE,
  INSTALL_STEPS,
  NEEDS,
  OWN_ACCOUNT,
  STORE_NOTES,
  STORES,
} from "../../src/lib/calendriel-app/calendriel-app";
import { axeViolations } from "./l9/axe";
import { readDist, sitemapPaths } from "./pages";

const source = readDist("calendriel-app/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const buy = buyState(CHECKOUT);

describe("/calendriel-app/ DOM", () => {
  it("renders title, store-only rows, tables, privacy link, disclosure, and keeps page noindex while closed", async () => {
    expect(text(main.querySelector("h1"))).toBe("Calendriel App");
    expect(text(main)).toContain("Nothing runs or deploys until you click Approve.");
    expect(text(main.querySelector("[data-own-account] h2"))).toBe(OWN_ACCOUNT.title);
    expect(text(main.querySelector("[data-own-account] p"))).toBe(OWN_ACCOUNT.note);
    expect(text(main.querySelector("[data-disclosure]"))).toBe(CALENDRIEL_DISCLOSURE);
    expect(main.querySelector("a[href='/privacy/']")).not.toBeNull();

    for (const app of AI_APPS) expect(text(main.querySelector("[data-apps]"))).toContain(app);
    expect([...main.querySelectorAll<HTMLElement>("[data-stores] > li")].map((r) => r.dataset.os)).toEqual(
      STORES.map((s) => s.os),
    );
    expect([...main.querySelectorAll("[data-adventures] tbody tr th")].map((th) => text(th))).toEqual(
      ADVENTURES.map((a) => a.name),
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
      expect(sitemapPaths()).not.toContain("/calendriel-app/");
    }

    const fullText = text(main);
    expect(fullText).not.toMatch(/`\/mcp`/);
    expect(fullText).not.toMatch(/\b(Flathub|Stripe|SFTP|Cursor|ChatGPT|OpenAI|GPT|Bard|Grok|xAI|Meta AI)\b/i);
    expect(fullText).not.toMatch(/\u2014|\s\u2013\s/);

    for (const a of main.querySelectorAll<HTMLAnchorElement>("a[href]")) {
      const href = a.getAttribute("href") ?? "";
      expect(href).toMatch(/^(#|\/|https:\/\/github\.com\/Colorado-Startups\/calendriel)/);
    }

    expect(text(main.querySelector("[data-colympus-cta] a.btn--gold[href='/colympus/']"))).toBe("Unlock inside Colympus");
    expect(text(main.querySelector("[data-colympus-buy] a.btn--gold[href='/colympus/']"))).toBe("Unlock inside Colympus");
    expect(text(main.querySelector("#buy"))).toContain("$99.99");
    expect(text(main.querySelector("#buy"))).not.toContain("$99 once");
    const description = page.querySelector("meta[name='description']")?.getAttribute("content") ?? "";
    expect(description.match(/\$99\.99 once/g)).toHaveLength(1);
    expect(fullText).not.toMatch(/sample mode/i);
    expect(await axeViolations(page.documentElement.outerHTML)).toEqual([]);
  });
});
