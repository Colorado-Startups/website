import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  BYOK_PROVIDERS,
  COLYMPUS_DISCLOSURE,
  COLYMPUS_LINUX_INSTALL_CMD,
  COLYMPUS_LINUX_RELEASE,
  PRICING,
  STORE_NOTES,
  TEAMMATES,
} from "../../src/lib/colympus/colympus";
import { axeViolations } from "./l9/axe";
import { DIST_DIR, readDist, sitemapPaths } from "./pages";

const source = readDist("colympus/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("/colympus/ DOM", () => {
  it("renders Character Shop with 10/10 portraits, purchase slots, pricing, and stays indexable", async () => {
    expect(text(main.querySelector("h1"))).toBe("Colympus");
    expect(page.querySelector("meta[name='robots']")?.getAttribute("content") ?? "").not.toMatch(/noindex/i);
    expect(sitemapPaths()).toContain("/colympus/");

    expect(text(main.querySelector("[data-disclosure]"))).toBe(COLYMPUS_DISCLOSURE);

    // Purchase-ready store slots stay closed until approved.
    expect(main.querySelector("[data-buy]")?.getAttribute("data-buy")).toBe("closed");
    expect([...main.querySelectorAll<HTMLElement>("[data-stores] > li")].map((li) => li.dataset.os)).toEqual([
      "mac",
      "windows",
    ]);
    expect(main.querySelectorAll("[data-store]").length).toBe(0);
    expect(text(main)).toContain(STORE_NOTES[0]);

    // 10/10 Character Shop cards with real portraits on disk.
    const cards = [...main.querySelectorAll<HTMLElement>("[data-teammate-card]")];
    expect(cards).toHaveLength(10);
    for (const card of cards) {
      const img = card.querySelector("img");
      expect(img, card.dataset.teammateCard).not.toBeNull();
      expect(img!.getAttribute("alt"), card.dataset.teammateCard).toContain("AI agent");
      expect(img!.getAttribute("loading")).toBe("lazy");
      const src = img!.getAttribute("src") ?? "";
      expect(existsSync(path.join(DIST_DIR, src.replace(/^\//, ""))), src).toBe(true);
      for (const entry of (img!.getAttribute("srcset") ?? "").split(", ")) {
        const url = entry.trim().split(" ")[0] ?? "";
        expect(existsSync(path.join(DIST_DIR, url.replace(/^\//, ""))), url).toBe(true);
      }
    }

    // Scannable table preserved alongside cards.
    const rows = [...main.querySelectorAll("[data-teammates] tbody tr")];
    expect(rows).toHaveLength(10);
    for (const teammate of TEAMMATES) {
      expect(text(main)).toContain(teammate.name);
    }

    const fullText = text(main);
    for (const provider of BYOK_PROVIDERS) {
      expect(fullText).toContain(provider);
    }
    for (const term of [
      PRICING.download,
      PRICING.teammateIap,
      PRICING.fullTeamPack,
      "Colorado Startups Founders Guild",
      "founders anywhere",
      "Download the Colympus app",
      "build with other founders in the state",
      "karma",
      "Ollama",
      "127.0.0.1",
      "Keychain",
      "Credential Locker",
      "Zero telemetry",
      "v1.1.0",
      "x64 & arm64",
      COLYMPUS_LINUX_INSTALL_CMD,
    ]) {
      expect(fullText, term).toContain(term);
    }

    const hrefs = [...main.querySelectorAll("a[href]")].map((a) => a.getAttribute("href") ?? "");
    expect(hrefs).toContain("/support/");
    expect(hrefs).toContain("/privacy/#colympus-desktop-app");
    expect(hrefs).toContain("/founders/");
    expect(hrefs).toContain(COLYMPUS_LINUX_RELEASE);
    for (const t of TEAMMATES) {
      if (t.appPage) expect(hrefs, t.appPage).toContain(t.appPage);
    }

    expect(fullText).not.toMatch(/sample mode/i);
    expect(fullText).not.toMatch(/founder game/i);
    expect(fullText).not.toMatch(/\u2014|\s\u2013\s/);
    expect(main.innerHTML).not.toMatch(/<!--/);

    expect(await axeViolations(page.documentElement.outerHTML)).toEqual([]);
  });
});
