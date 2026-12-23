import { describe, expect, it } from "vitest";

import { CONTACT_EMAIL, POSTAL_ADDRESS } from "../../src/components/info/links";
import { axeViolations } from "./l9/axe";
import { readDist, sitemapPaths } from "./pages";

const source = readDist("support/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("/support/ DOM", () => {
  it("renders title, contact info, issue reporting links, store help, and stays indexable in sitemap", async () => {
    expect(text(main.querySelector("h1"))).toBe("Support");
    expect(page.querySelector("meta[name='robots']")?.getAttribute("content") ?? "").not.toMatch(/noindex/i);
    expect(sitemapPaths()).toContain("/support/");

    const emailLinks = [...main.querySelectorAll(`a[href^="mailto:${CONTACT_EMAIL}"]`)];
    expect(emailLinks.length).toBeGreaterThanOrEqual(1);
    expect(text(emailLinks[0])).toBe(CONTACT_EMAIL);

    const address = main.querySelector("address")!;
    for (const line of POSTAL_ADDRESS) expect(text(address)).toContain(line);

    const hrefs = [...main.querySelectorAll("a[href]")].map((a) => a.getAttribute("href") ?? "");
    for (const target of [
      "https://github.com/Colorado-Startups/colympus/issues/new/choose",
      "https://github.com/Colorado-Startups/colympus/wiki",
      "https://github.com/Colorado-Startups/colympus/security/advisories/new",
      "https://github.com/Colorado-Startups/website/issues/new/choose",
      "/colympus/",
      "/colympus/app/",
      "/privacy/#colympus-desktop-app",
    ]) {
      expect(hrefs, target).toContain(target);
    }

    const fullText = text(main);
    expect(fullText).toContain("Restore Purchases");
    expect(fullText).not.toMatch(/\u2014|\s\u2013\s/);
    expect(main.innerHTML).not.toMatch(/<!--/);

    expect(await axeViolations(page.documentElement.outerHTML)).toEqual([]);
  });
});
