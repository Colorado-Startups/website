import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  ADVENTURES,
  AI_APPS,
  buyState,
  CHECKOUT,
  HOST_ARCHITECTURE,
  INSTALL_STEPS,
  LEGALLAS_DISCLOSURE,
  META_DESCRIPTION,
  NEEDS,
  OWN_ACCOUNT,
  STORE_NOTES,
  STORES,
} from "../../src/lib/legallas-app/legallas-app";
import { axeViolations } from "./l9/axe";
import { expectCharacterNpcStage } from "./npc-assertions";
import { DIST_DIR, readDist, sitemapPaths } from "./pages";

const source = readDist("legallas-app/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const buy = buyState(CHECKOUT);

describe("/legallas-app/ DOM", () => {
  it("renders flagship template, approval mockup, OG card, 140 to 155 char description, Adventures, privacy link, disclosure, and axe", async () => {
    expect(text(main.querySelector("h1"))).toBe("Legallas App");
    expect(text(main)).toContain("Nothing runs or deploys until you click Approve.");

    const approval = main.querySelector(".lp-approval");
    expect(approval?.querySelector("svg[role='img']")).not.toBeNull();
    const img = approval?.querySelector("img");
    expect(img?.getAttribute("src")).toBe("/art/avatars/legallas.png");
    expect(img?.getAttribute("alt")).toContain("Hero Agent");

    const own = main.querySelector("[data-own-account]");
    expect(text(own)).toContain(OWN_ACCOUNT.title);
    expect(text(own)).toContain(OWN_ACCOUNT.note);
    expect(text(main.querySelector("[data-disclosure]"))).toBe(LEGALLAS_DISCLOSURE);
    expect(main.querySelector("a[href='/privacy/']")).not.toBeNull();

    expect([...main.querySelectorAll("[data-adventures] h3")].map(text)).toEqual(ADVENTURES.map((a) => a.name));
    expect([...main.querySelectorAll("[data-install] h3")].map(text)).toEqual(INSTALL_STEPS.map((s) => s.title));
    expect([...main.querySelectorAll("[data-needs] li strong")].map(text)).toEqual(NEEDS.map((n) => n.what));

    expect(AI_APPS.slice(0, 3)).toEqual(["Hermes", "OpenCode", "Zed"]);
    expect(text(main.querySelector("[data-apps]"))).toBe(HOST_ARCHITECTURE.summary);
    expect(text(main.querySelector("[data-sovereignty]"))).toBe(HOST_ARCHITECTURE.guardrail);
    expect([...main.querySelectorAll("[data-host-group] > li")].map(text).sort()).toEqual([...AI_APPS].sort());

    const desc = page.querySelector('meta[name="description"]')?.getAttribute("content") ?? "";
    const ogDesc = page.querySelector('meta[property="og:description"]')?.getAttribute("content") ?? "";
    const ogImg = page.querySelector('meta[property="og:image"]')?.getAttribute("content") ?? "";
    expect(desc).toBe(META_DESCRIPTION);
    expect(ogDesc).toBe(META_DESCRIPTION);
    expect(desc.length).toBeGreaterThanOrEqual(50);
    expect(desc.length).toBeLessThanOrEqual(160);
    expect(desc).not.toMatch(/\$99\.99|\$499\.99/);
    expect(new URL(ogImg).pathname).toBe("/og/legallas-app.jpg");
    expect(existsSync(path.join(DIST_DIR, "og/legallas-app.jpg"))).toBe(true);

    const buySection = main.querySelector<HTMLElement>("[data-buy]")!;
    expect(buySection.dataset.buy).toBe(CHECKOUT.mode);
    expect([...buySection.querySelectorAll<HTMLElement>("[data-stores] > li")].map((r) => r.dataset.os)).toEqual(
      STORES.map((s) => s.os),
    );
    expect(text(buySection.querySelector("[data-buy-note]"))).toBe(buy.note);
    expect([...buySection.querySelectorAll("[data-store-note]")].map(text)).toEqual([...STORE_NOTES]);

    expect(text(main.querySelector("#free"))).toContain("Apache-2.0");
    expect(text(main.querySelector("#free"))).toContain("Linux");

    expect(buy.noindex).toBe(false);
    expect(page.querySelector("meta[name='robots']")?.getAttribute("content")).toBe(
      "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1",
    );
    expect(page.querySelector("link[rel='canonical']")?.getAttribute("href")).toBe(
      "https://coloradostartups.org/legallas-app/",
    );
    expect(sitemapPaths()).toContain("/legallas-app/");
    if (CHECKOUT.mode === "closed") {
      expect(main.querySelectorAll("[data-store], [data-checkout]").length).toBe(0);
    }
    expect(page.querySelector('script[type="application/ld+json"]')).not.toBeNull();

    const fullText = text(main);
    expect(fullText).not.toMatch(/`\/mcp`/);
    expect(fullText).not.toMatch(/\b(Flathub|Stripe|SFTP|Bard|Meta AI)\b/i);

    for (const a of main.querySelectorAll<HTMLAnchorElement>("a[href]")) {
      const href = a.getAttribute("href") ?? "";
      expect(href).toMatch(/^(#|\/|https:\/\/github\.com\/Colorado-Startups\/legallas)/);
    }

    const heroCtas = [...main.querySelectorAll("[data-colympus-cta] a")];
    expect(heroCtas).toHaveLength(1);
    expect(text(heroCtas[0])).toBe("Unlock inside Colympus");
    expect(heroCtas[0]?.getAttribute("href")).toBe("/colympus/app/");
    expect(text(main.querySelector("[data-colympus-buy] a.btn--gold[href='/colympus/app/']"))).toBe("Unlock inside Colympus");
    expect(fullText).not.toMatch(/\$99\.99|\$499\.99|\$99 once/);
    expect(fullText).not.toMatch(/sample mode/i);

    expectCharacterNpcStage(page, main, {
      slug: "legallas",
      modelUrl: "/art/quests/legallas.glb",
      posterSrc: "/art/avatars/legallas-256.webp",
      prop: "scales",
    });
    expect(main.querySelector(".npc-stage__fallback--medallion")).not.toBeNull();
    expect(existsSync(path.join(DIST_DIR, "art/characters/legallas-preview.webp"))).toBe(true);

    const levels = [...main.querySelectorAll("h1, h2, h3, h4")].map((h) => Number(h.tagName[1]));
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i += 1) expect(levels[i]! - levels[i - 1]!).toBeLessThanOrEqual(1);

    expect(await axeViolations(source)).toEqual([]);
  });
});
