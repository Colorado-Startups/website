import { describe, expect, it } from "vitest";

import {
  BYOK_PROVIDERS,
  COLYMPUS_DISCLOSURE,
  COLYMPUS_LINUX_INSTALL_CMD,
  COLYMPUS_LINUX_RELEASE,
  TEAMMATES,
} from "../../src/lib/colympus/colympus";
import { axeViolations } from "./l9/axe";
import { readDist, sitemapPaths } from "./pages";

const source = readDist("colympus/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("/colympus/ DOM", () => {
  it("renders title, all 10 AI teammates, BYOK providers, privacy controls, and stays indexable in sitemap", async () => {
    expect(text(main.querySelector("h1"))).toBe("Colympus");
    expect(page.querySelector("meta[name='robots']")?.getAttribute("content") ?? "").not.toMatch(/noindex/i);
    expect(sitemapPaths()).toContain("/colympus/");

    expect(text(main.querySelector("[data-disclosure]"))).toBe(COLYMPUS_DISCLOSURE);

    const rows = [...main.querySelectorAll("[data-teammates] tbody tr")];
    expect(rows).toHaveLength(10);
    for (const teammate of TEAMMATES) {
      expect(text(main)).toContain(teammate.name);
    }

    const fullText = text(main);
    for (const provider of BYOK_PROVIDERS) {
      expect(fullText).toContain(provider);
    }
    for (const term of ["Ollama", "127.0.0.1", "Keychain", "Credential Locker", "Zero telemetry", "Sample Mode", "v1.1.0", "x64 & arm64", COLYMPUS_LINUX_INSTALL_CMD]) {
      expect(fullText, term).toContain(term);
    }

    const hrefs = [...main.querySelectorAll("a[href]")].map((a) => a.getAttribute("href") ?? "");
    expect(hrefs).toContain("/support/");
    expect(hrefs).toContain("/privacy/#colympus-desktop-app");
    expect(hrefs).toContain(COLYMPUS_LINUX_RELEASE);

    expect(fullText).not.toMatch(/\u2014|\s\u2013\s/);
    expect(main.innerHTML).not.toMatch(/<!--/);

    expect(await axeViolations(page.documentElement.outerHTML)).toEqual([]);
  });
});
