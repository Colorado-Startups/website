import { describe, expect, it } from "vitest";

import {
  AI_APPS,
  buyState,
  CAPABILITIES,
  CHECKOUT,
  COMPARE,
  INSTALL_STEPS,
  NEEDS,
  OWN_ACCOUNT,
  RESOURZEUS_DISCLOSURE,
  RESOURZEUS_RELEASE_LINUX,
  STORE_NOTES,
  STORES,
} from "../../src/lib/resourzeus-app/resourzeus-app";
import { axeViolations } from "./l9/axe";
import { readDist, sitemapPaths } from "./pages";

const source = readDist("resourzeus-app/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const buy = buyState(CHECKOUT);

describe("/resourzeus-app/ DOM", () => {
  it("renders title, store rows, open-source Linux section, privacy link, disclosure, and keeps page noindex while closed", async () => {
    expect(text(main.querySelector("h1"))).toBe("Resourzeus App");
    expect(text(main)).toContain("Nothing runs or deploys until you click Approve.");
    expect(text(main.querySelector("[data-own-account] h2"))).toBe(OWN_ACCOUNT.title);
    expect(text(main.querySelector("[data-own-account] p"))).toBe(OWN_ACCOUNT.note);
    expect(text(main.querySelector("[data-disclosure]"))).toBe(RESOURZEUS_DISCLOSURE);
    expect(main.querySelector("a[href='/privacy/']")).not.toBeNull();

    for (const app of AI_APPS) expect(text(main.querySelector("[data-apps]"))).toContain(app);
    expect([...main.querySelectorAll<HTMLElement>("[data-stores] > li")].map((r) => r.dataset.os)).toEqual(
      STORES.map((s) => s.os),
    );
    expect([...main.querySelectorAll("[data-capabilities] tbody tr th")].map((th) => text(th))).toEqual(
      CAPABILITIES.map((c) => c.name),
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
    expect(text(main.querySelector("#open-source"))).toContain("Apache-2.0");
    expect(text(main.querySelector("#open-source"))).toContain("Linux");
    expect(main.querySelector(`#open-source a[href='${RESOURZEUS_RELEASE_LINUX}']`)).not.toBeNull();

    if (buy.noindex) {
      expect(page.querySelector("meta[name='robots']")?.getAttribute("content")).toBe("noindex");
      expect(main.querySelectorAll("[data-store], [data-checkout]").length).toBe(0);
      expect(sitemapPaths()).not.toContain("/resourzeus-app/");
    }

    const fullText = text(main);
    expect(fullText).not.toMatch(/`\/mcp`/);
    expect(fullText).not.toMatch(/\b(Flathub|Stripe|SFTP|Cursor|ChatGPT|OpenAI|GPT|Bard|AI Studio|Grok|xAI|Meta AI|XP|quest|streak|trophy)\b/i);
    expect(fullText).not.toMatch(/\u2014|\s\u2013\s/);

    for (const a of main.querySelectorAll<HTMLAnchorElement>("a[href]")) {
      const href = a.getAttribute("href") ?? "";
      expect(href).toMatch(/^(#|\/|https:\/\/github\.com\/Colorado-Startups\/resourzeus)/);
    }

    expect(text(main.querySelector("[data-colympus-cta] a.btn--gold[href='/colympus/']"))).toBe("Unlock inside Colympus");
    expect(text(main.querySelector("[data-colympus-buy] a.btn--gold[href='/colympus/']"))).toBe("Unlock inside Colympus");
    expect(text(main.querySelector("#buy"))).toContain("$99.99");
    expect(text(main.querySelector("#buy"))).not.toContain("$99 once");
    expect(fullText).not.toMatch(/sample mode/i);
    expect(await axeViolations(page.documentElement.outerHTML)).toEqual([]);
  });
});
