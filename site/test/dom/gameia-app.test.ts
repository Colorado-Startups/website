import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  AI_APPS,
  buyState,
  CAPABILITIES,
  CHECKOUT,
  GAMEIA_DEMO,
  GAMEIA_DISCLOSURE,
  GAMEIA_RELEASE_LINUX,
  HOST_ARCHITECTURE,
  INSTALL_STEPS,
  META_DESCRIPTION,
  NEEDS,
  OWN_ACCOUNT,
  STORE_NOTES,
  STORES,
} from "../../src/lib/gameia-app/gameia-app";
import { axeViolations } from "./l9/axe";
import { expectCharacterNpcStage } from "./npc-assertions";
import { DIST_DIR, readDist, sitemapPaths } from "./pages";

const source = readDist("gameia-app/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const buy = buyState(CHECKOUT);

describe("/gameia-app/ DOM", () => {
  it("renders flagship template, 3D prism NPC stage, approval mockup, OG card, open-source Linux section, privacy link, disclosure, and axe", async () => {
    expect(text(main.querySelector("h1"))).toBe("Gameia App");
    expect(text(main)).toContain("Nothing runs or deploys until you click Approve.");

    expectCharacterNpcStage(page, main, {
      slug: "gameia",
      modelUrl: "/art/quests/gameia.glb",
      posterSrc: "/art/avatars/gameia-256.webp",
      prop: "prism",
    });

    const approval = main.querySelector(".lp-approval");
    expect(approval?.querySelector("svg[role='img']")).not.toBeNull();
    const img = approval?.querySelector("img");
    expect(img?.getAttribute("src")).toBe("/art/avatars/gameia.png");
    expect(img?.getAttribute("alt")).toContain("AI agent");

    const own = main.querySelector("[data-own-account]");
    expect(text(own)).toContain(OWN_ACCOUNT.title);
    expect(text(own)).toContain(OWN_ACCOUNT.note);
    expect(text(main.querySelector("[data-disclosure]"))).toBe(GAMEIA_DISCLOSURE);
    expect(main.querySelector("a[href='/privacy/']")).not.toBeNull();

    expect([...main.querySelectorAll("[data-capabilities] h3")].map(text)).toEqual(CAPABILITIES.map((c) => c.name));
    expect([...main.querySelectorAll("[data-install] h3")].map(text)).toEqual(INSTALL_STEPS.map((s) => s.title));
    expect([...main.querySelectorAll("[data-needs] li strong")].map(text)).toEqual(NEEDS.map((n) => n.what));

    expect(AI_APPS.slice(0, 3)).toEqual(["Hermes", "OpenCode", "Devin"]);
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
    expect(new URL(ogImg).pathname).toBe("/og/gameia-app.jpg");
    expect(existsSync(path.join(DIST_DIR, "og/gameia-app.jpg"))).toBe(true);

    const buySection = main.querySelector<HTMLElement>("[data-buy]")!;
    expect(buySection.dataset.buy).toBe(CHECKOUT.mode);
    expect([...buySection.querySelectorAll<HTMLElement>("[data-stores] > li")].map((r) => r.dataset.os)).toEqual(
      STORES.map((s) => s.os),
    );
    expect(text(buySection.querySelector("[data-buy-note]"))).toBe(buy.note);
    expect([...buySection.querySelectorAll("[data-store-note]")].map(text)).toEqual([...STORE_NOTES]);

    expect(text(main.querySelector("#open-source"))).toContain("Apache-2.0");
    expect(text(main.querySelector("#open-source"))).toContain("Linux");
    expect(main.querySelector(`#open-source a[href='${GAMEIA_RELEASE_LINUX}']`)).not.toBeNull();
    expect(main.querySelector(`#open-source a[href='${GAMEIA_DEMO}']`)).not.toBeNull();

    if (buy.noindex) {
      expect(page.querySelector("meta[name='robots']")?.getAttribute("content")).toBe("noindex");
      expect(main.querySelectorAll("[data-store], [data-checkout]").length).toBe(0);
      expect(sitemapPaths()).not.toContain("/gameia-app/");
    }

    const fullText = text(main);
    expect(fullText).not.toMatch(/`\/mcp`/);
    expect(fullText).not.toMatch(/\b(Flathub|Stripe|SFTP|Bard|Meta AI)\b/i);

    for (const a of main.querySelectorAll<HTMLAnchorElement>("a[href]")) {
      const href = a.getAttribute("href") ?? "";
      expect(href).toMatch(/^(#|\/|https:\/\/github\.com\/Colorado-Startups\/gameia(\/|$)|https:\/\/gameia-demo\.coloradostartups\.workers\.dev\/$)/);
    }

    const heroCtas = [...main.querySelectorAll("[data-colympus-cta] a")];
    expect(heroCtas).toHaveLength(1);
    expect(text(heroCtas[0])).toBe("Unlock inside Colympus");
    expect(heroCtas[0]?.getAttribute("href")).toBe("/colympus/");
    expect(text(main.querySelector("[data-colympus-buy] a.btn--gold[href='/colympus/']"))).toBe("Unlock inside Colympus");
    expect(fullText).not.toMatch(/\$99\.99|\$499\.99|\$99 once/);
    expect(fullText).not.toMatch(/sample mode/i);

    const levels = [...main.querySelectorAll("h1, h2, h3, h4")].map((h) => Number(h.tagName[1]));
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i += 1) expect(levels[i]! - levels[i - 1]!).toBeLessThanOrEqual(1);

    expect(await axeViolations(source)).toEqual([]);
  });
});
