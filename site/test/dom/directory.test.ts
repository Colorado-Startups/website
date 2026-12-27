// /directory/ over the built site: confirms guest sign-in CTAs preserve
// ?next=%2Fdirectory%2F through /login/ (#557).
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { readDist, SITE_DIR } from "./pages";

const page = new DOMParser().parseFromString(readDist("directory/index.html"), "text/html");

describe("/directory/", () => {
  it("preserves ?next=/directory/ on guest sign-in CTAs and keeps claim link (#557)", () => {
    const guest = page.querySelector<HTMLElement>("[data-dir-guest]");
    expect(guest).not.toBeNull();
    const links = [...guest!.querySelectorAll<HTMLAnchorElement>(".btn-row a")].map((a) => ({
      text: a.textContent?.trim(),
      href: a.getAttribute("href"),
    }));
    expect(links).toEqual([
      { text: "Log in", href: "/login/?next=%2Fdirectory%2F" },
      { text: "Send 1-click email link", href: "/login/?mode=magic&next=%2Fdirectory%2F" },
      { text: "Claim your profile", href: "/account/?claim=startuper#claims" },
    ]);
  });

  it("renders accessible mobile filter toggle, clear button, and back-to-filters link", () => {
    const filters = page.querySelector<HTMLElement>("#dir-filters[role='search']");
    expect(filters).not.toBeNull();
    const toggle = filters!.querySelector<HTMLButtonElement>("[data-dir-filter-toggle]");
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
    expect(toggle?.getAttribute("aria-controls")).toBe("dir-more-filters");
    expect(filters!.querySelector("#dir-more-filters")).not.toBeNull();
    expect(page.querySelector("[data-dir-clear]")?.hasAttribute("hidden")).toBe(true);
    const back = page.querySelector<HTMLElement>("[data-dir-back]");
    expect(back?.hasAttribute("hidden")).toBe(true);
    expect(back?.querySelector("a")?.getAttribute("href")).toBe("#dir-filters-top");
    const anchor = page.querySelector<HTMLElement>("#dir-filters-top");
    expect(anchor).not.toBeNull();
    expect(filters!.contains(anchor)).toBe(false);
    const inlineCss = [...page.querySelectorAll("style")].map((s) => s.textContent ?? "").join(" ");
    const linkedCss = [...page.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href^="/_astro/"]')]
      .map((l) => readFileSync(path.join(SITE_DIR, "dist", l.getAttribute("href")!.slice(1)), "utf8"))
      .join(" ");
    const css = `${inlineCss} ${linkedCss}`;
    expect(css).toContain(".dir-filters.panel");
    expect(css).toContain(".btn.dir-filter-toggle");
  });
});
