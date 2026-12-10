import { describe, expect, it } from "vitest";

import {
  AI_APPS,
  buyState,
  CHECKOUT,
  COMPARE,
  INSTALL_STEPS,
  MAILADRIEL_DISCLOSURE,
  NEEDS,
  OWN_ACCOUNT,
  STORE_NOTES,
  STORES,
} from "../../src/lib/mailadriel-app/mailadriel-app";
import { axeViolations } from "./l9/axe";
import { readDist, sitemapPaths } from "./pages";

const source = readDist("mailadriel-app/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const buy = buyState(CHECKOUT);

describe("/mailadriel-app/ DOM", () => {
  it("renders title, store-only rows, tables, privacy link, disclosure, and keeps page noindex while closed", async () => {
    expect(text(main.querySelector("h1"))).toBe("Mailadriel App");
    expect(text(main)).toContain("Nothing sends or changes until you click Seal & Release.");
    expect(text(main.querySelector("[data-own-account] h2"))).toBe(OWN_ACCOUNT.title);
    expect(text(main.querySelector("[data-own-account] p"))).toBe(OWN_ACCOUNT.note);
    expect(text(main.querySelector("[data-disclosure]"))).toBe(MAILADRIEL_DISCLOSURE);
    expect(main.querySelector("a[href='/privacy/']")).not.toBeNull();

    for (const app of AI_APPS) expect(text(main.querySelector("[data-apps]"))).toContain(app);
    expect([...main.querySelectorAll<HTMLElement>("[data-stores] > li")].map((r) => r.dataset.os)).toEqual(
      STORES.map((s) => s.os),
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

    if (buy.noindex) {
      expect(page.querySelector("meta[name='robots']")?.getAttribute("content")).toBe("noindex");
      expect(main.querySelectorAll("[data-store], [data-checkout]").length).toBe(0);
      expect(sitemapPaths()).not.toContain("/mailadriel-app/");
    }

    const fullText = text(main);
    expect(fullText).not.toMatch(/`\/mcp`/);
    expect(fullText).not.toMatch(/\b(Flathub|Stripe|SFTP|Cursor|ChatGPT|OpenAI|GPT|Bard|Grok|xAI|Meta AI)\b/i);
    expect(fullText).not.toMatch(/\bLinux\b/);

    for (const a of main.querySelectorAll<HTMLAnchorElement>("a[href]")) {
      const href = a.getAttribute("href") ?? "";
      expect(href).toMatch(/^(#|\/|https:\/\/github\.com\/Colorado-Startups\/mailadriel)/);
    }

    expect(await axeViolations(page.documentElement.outerHTML)).toEqual([]);
  });
});
