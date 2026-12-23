import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { LINKEN_DISCLOSURE, LINKEN_REPO } from "../../src/lib/linken-app/linken-app";
import { axeViolations } from "./l9/axe";
import { DIST_DIR, readDist, sitemapPaths } from "./pages";

const source = readDist("linken-app/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("/linken-app/ DOM", () => {
  it("renders unified character page with Colympus CTA, Open State, privacy line, disclosure, OG card, and axe", async () => {
    expect(text(main.querySelector("h1"))).toBe("Linken App");
    expect(page.querySelector("meta[name='robots']")?.getAttribute("content") ?? "").not.toMatch(/noindex/i);
    expect(sitemapPaths()).toContain("/linken-app/");

    // Preserve first-picture SVG-before-avatar invariant and AI agent alt text.
    const preview = main.querySelector(".lp-approval");
    expect(preview?.querySelector("svg[role='img']")).not.toBeNull();
    const img = preview?.querySelector("img");
    expect(img?.getAttribute("src")).toBe("/art/avatars/linken.png");
    expect(img?.getAttribute("alt")).toContain("AI agent");

    // Required AI disclosure and privacy policy link.
    expect(text(main.querySelector("[data-disclosure]"))).toBe(LINKEN_DISCLOSURE);
    expect(main.querySelector("a[href='/privacy/']")).not.toBeNull();
    expect(text(main)).toContain("No one but you sees your data.");

    // Open State messaging and quiet open-source link.
    expect(text(main)).toContain("open-weight model on Cloudflare");
    expect(main.querySelector("a[href='/colympus/']")).not.toBeNull();
    expect(main.querySelector(`a[href='${LINKEN_REPO}']`)).not.toBeNull();

    // No pricing clutter on character sheets.
    expect(main.querySelector(".lp-pricing")).toBeNull();

    // Dedicated OG image exists on disk.
    expect(existsSync(path.join(DIST_DIR, "og/linken-app.jpg"))).toBe(true);

    // Accessibility check.
    expect(await axeViolations(page.documentElement.outerHTML)).toEqual([]);
  });
});
