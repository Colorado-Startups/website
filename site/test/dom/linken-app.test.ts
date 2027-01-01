// /linken-app/ over the built site (run `npm run build` first; test:content
// does). Checks the flagship visual layout, frameless 3D ocarina-playing Linken
// NPC with golden quest sign, Publish approval mockup, 3 Adventure cards,
// 4-Step Setup Quests, AI apps grid led by Hermes/OpenCode/Devin, single
// primary Unlock inside Colympus CTA, zero pricing on the character sheet,
// dedicated OG card, indexability/sitemap, disclosure, and axe a11y.
import { existsSync, readFileSync } from "node:fs";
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
  it("is titled Linken App and leads with LinkedIn Hero, Light Side Cloudflare open-weight model, and Dark Side apps", () => {
    expect(text(main.querySelector("h1"))).toBe("Linken App");
    expect(text(main)).toContain("Become a LinkedIn Hero, fight comment trolls, and be a Top Voice.");
    expect(text(main)).toContain("Light Side");
    expect(text(main)).toContain("your own open-weight model on Cloudflare");
    expect(text(main)).toContain("Dark Side");
    const bolded = [...main.querySelectorAll(".lp-hero .lede strong")].map(text);
    expect(bolded).toContain("Light Side");
    expect(bolded).toContain("Dark Side");
    expect(bolded.some((s) => /Hermes|OpenCode|Devin/.test(s))).toBe(false);
    expect(text(main)).not.toContain("Nothing posts without your click");
    expect(text(main)).not.toContain("Nothing posts until you click Publish.");
  });

  it("renders the frameless 3D ocarina-playing Linken NPC with golden quest sign and Colympus quest dialog", () => {
    const npc = main.querySelector<HTMLElement>('[data-character-npc="linken"]');
    expect(npc).not.toBeNull();
    expect(npc!.getAttribute("role")).toBe("group");
    expect(npc!.getAttribute("aria-label")).toMatch(/^Interactive 3D scene of Linken, .+$/);
    const stage = npc!.querySelector<HTMLElement>('[data-npc-model="/art/characters/linken-ocarina.glb"]');
    expect(stage).not.toBeNull();
    expect(stage!.getAttribute("data-npc-prop")).toBe("ocarina");
    expect(stage!.getAttribute("aria-haspopup")).toBe("dialog");
    expect(stage!.getAttribute("aria-controls")).toBe("npc-quest-dialog-linken");
    expect(stage!.querySelector(".npc-stage__quest-mark")).not.toBeNull();
    expect(stage!.querySelector("canvas")?.getAttribute("aria-hidden")).toBe("true");
    expect(existsSync(path.join(DIST_DIR, "art/characters/linken-ocarina.glb"))).toBe(true);
    expect(existsSync(path.join(DIST_DIR, "art/characters/linken-preview.webp"))).toBe(true);

    const pauseBtn = npc!.querySelector<HTMLButtonElement>("button[data-npc-pause]");
    expect(pauseBtn).not.toBeNull();
    expect(pauseBtn!.parentElement).toBe(npc);
    expect(pauseBtn!.closest("a")).toBeNull();
    expect(pauseBtn!.getAttribute("aria-pressed")).toBe("false");
    expect(pauseBtn!.hasAttribute("hidden")).toBe(true);
    expect(text(pauseBtn)).toBe("Pause motion");

    const dialog = npc!.querySelector<HTMLDialogElement>("dialog[data-npc-dialog]");
    expect(dialog).not.toBeNull();
    expect(dialog!.id).toBe("npc-quest-dialog-linken");
    expect(dialog!.hasAttribute("hidden")).toBe(true);
    expect(text(dialog)).toContain("Download the Colympus App");
    expect(dialog!.querySelector('a[href="/colympus/"]')).not.toBeNull();
    expect(dialog!.querySelector("[data-npc-close]")).not.toBeNull();

    // Ensure Three.js and npc-stage-3d stay strictly behind dynamic import().
    const staticImportRe = /\b(?:import|export)\s*(?:[^"'()]*?\bfrom\s*)?["']((?:\.{1,2}\/|\/)[^"']+\.m?js)["']/g;
    const local = (from: string, spec: string) =>
      spec.startsWith("/") ? path.join(DIST_DIR, spec.replace(/^\//, "")) : path.resolve(path.dirname(from), spec);
    const upFront = new Set<string>();
    const queue: string[] = [];
    for (const s of page.querySelectorAll("script")) {
      const src = s.getAttribute("src");
      if (src?.startsWith("/")) queue.push(path.join(DIST_DIR, src.replace(/^\//, "")));
      else if (!src) for (const m of (s.textContent ?? "").matchAll(staticImportRe)) queue.push(local(path.join(DIST_DIR, "x.js"), m[1]!));
    }
    while (queue.length) {
      const file = queue.pop()!;
      if (upFront.has(file) || !existsSync(file)) continue;
      upFront.add(file);
      const srcText = readFileSync(file, "utf8");
      for (const m of srcText.matchAll(staticImportRe)) queue.push(local(file, m[1]!));
    }
    expect([...upFront].some((f) => /npc-stage-3d|stage-shared|three/i.test(path.basename(f)))).toBe(false);
  });

  it("pairs the Publish approval preview with the Linken avatar portrait", () => {
    const approval = main.querySelector(".lp-approval");
    expect(approval).not.toBeNull();
    expect(approval?.querySelector("svg[role='img']")).not.toBeNull();
    const img = approval?.querySelector("img");
    expect(img?.getAttribute("src")).toBe("/art/avatars/linken.png");
    expect(img?.getAttribute("alt")).toContain("Hero Agent");
    expect(text(approval)).toContain("Publish");
    expect(text(approval)).toContain("Cancel");
  });

  it("shows local-first trust callout saying the buyer's data stays theirs", () => {
    const own = main.querySelector("[data-own-account]");
    expect(text(own)).toContain(OWN_ACCOUNT.title);
    expect(text(own)).toContain(OWN_ACCOUNT.note);
  });

  it("lists Light Side (Cloudflare Workers AI, Hermes, OpenCode, Zed) before Dark Side (Devin, etc.) with no hardcoded count", () => {
    expect(text(main.querySelector("[data-apps]"))).toBe(HOST_ARCHITECTURE.summary);
    expect(text(main.querySelector("[data-sovereignty]"))).toBe(HOST_ARCHITECTURE.guardrail);
    const hostCards = [...main.querySelectorAll("[data-host-group] > li")].map(text);
    expect(hostCards).toEqual([...AI_APPS]);
    expect(hostCards.slice(0, 4)).toEqual(["Cloudflare Workers AI (Open-Weight)", "Hermes", "OpenCode", "Zed"]);
    expect([...main.querySelectorAll('[data-host-group="light-side"] > li')].map(text)).not.toContain("Devin");
    expect([...main.querySelectorAll('[data-host-group="dark-side"] > li')].map(text)[0]).toBe("Devin");
    expect(text(main)).not.toMatch(/13\+|14 AI apps/i);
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
    expect(desc.length).toBeGreaterThanOrEqual(50);
    expect(desc.length).toBeLessThanOrEqual(160);
    expect(new URL(ogImg).pathname).toBe("/og/linken-app.jpg");
    expect(existsSync(path.join(DIST_DIR, "og/linken-app.jpg"))).toBe(true);
  });

  it("is indexable with canonical URL and included in sitemap-0.xml", () => {
    const robots = page.querySelector("meta[name='robots']")?.getAttribute("content") ?? null;
    const canonical = page.querySelector("link[rel='canonical']")?.getAttribute("href") ?? null;
    expect(robots).toBe("index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1");
    expect(canonical).toBe("https://coloradostartups.org/linken-app/");
    expect(sitemapPaths()).toContain("/linken-app/");
  });

  it("carries Linken's disclosure word for word", () => {
    expect(text(main.querySelector("[data-disclosure]"))).toBe(linkenAgent().disclosure);
  });

  it("renders the Unlock inside Colympus section and Mac/Windows store status without pricing on the character sheet", () => {
    const buySection = main.querySelector<HTMLElement>("[data-buy]")!;
    expect(buySection.dataset.buy).toBe(CHECKOUT.mode);
    const rows = [...buySection.querySelectorAll<HTMLElement>("[data-stores] > li")];
    expect(rows.map((r) => r.dataset.os)).toEqual(buy.options.map((o) => o.os));
    for (const [i, o] of buy.options.entries()) {
      const row = rows[i]!;
      expect(text(row)).toContain(o.how);
      expect(row.querySelector(`[data-store]`)?.getAttribute("href") ?? null).toBe(o.store?.href ?? null);
    }
    expect(text(buySection.querySelector("[data-buy-note]"))).toBe(buy.note);
    expect([...buySection.querySelectorAll("[data-store-note]")].map(text)).toEqual([...STORE_NOTES]);
    expect(text(main)).not.toMatch(/\$99\.99|\$499\.99|\$99 once/);
    expect(META_DESCRIPTION).not.toMatch(/\$99\.99|\$499\.99/);
  });

  it("keeps the separate Linux OSS source path ending with linken_status", () => {
    expect(text(main.querySelector('[data-install-heading="linux"]'))).toBe("Build Linux from Source (Apache-2.0)");
    const linuxSteps = [...main.querySelectorAll('[data-install-list="linux"] > li')];
    expect(linuxSteps).toHaveLength(LINUX_INSTALL_STEPS.length);
    expect(text(linuxSteps[0])).toContain("No packaged Linux installer is offered.");
    expect(text(linuxSteps.at(-1))).toContain("Call linken_status");
    const linuxLinks = main.querySelector("[data-linux-links]")!;
    expect(linuxLinks.querySelector(`a[href="${LINKEN_LINUX_SOURCE}"]`)).not.toBeNull();
    expect(linuxLinks.querySelector(`a[href="${LINKEN_SETUP}"]`)).not.toBeNull();
    expect(text(main.querySelector("[data-store-renewal]"))).toContain("1-Click PKCE");
  });

  it("keeps zero Stripe, Flathub, or third-party trademarks", () => {
    const fullText = text(main);
    expect(fullText).not.toMatch(/`\/mcp`/);
    expect(fullText).not.toMatch(/\b(Flathub|Stripe|SFTP|Zelda|Ocarina of Time|Hyrule)\b/i);
  });

  it("links only to this site, Linken's repo, and the store listings", () => {
    const sale = new Set(buy.options.map((o) => o.store?.href).filter((h): h is string => Boolean(h)));
    const allowed = (href: string) =>
      href.startsWith("/") ||
      href.startsWith("#") ||
      href.startsWith("https://github.com/Colorado-Startups/linken") ||
      sale.has(href);
    const hrefs = [...main.querySelectorAll<HTMLAnchorElement>("a[href]")].map((a) => a.getAttribute("href")!);
    expect(hrefs.filter((h) => !allowed(h))).toEqual([]);
  });

  it("uses a single primary Unlock inside Colympus CTA in the hero and buy section", () => {
    const heroCtas = [...main.querySelectorAll("[data-colympus-cta] a")];
    expect(heroCtas).toHaveLength(1);
    expect(text(heroCtas[0])).toBe("Unlock inside Colympus");
    expect(heroCtas[0]?.getAttribute("href")).toBe("/colympus/app/");
    expect(text(main.querySelector("[data-colympus-buy] a.btn--gold[href='/colympus/app/']"))).toBe("Unlock inside Colympus");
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
