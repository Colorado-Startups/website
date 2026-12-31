// DOM, accessibility, brand, and content-policy checks for /sponsors/ over the
// built site (run `CS_PEOPLE_FIXTURES=1 npm run build` first).
import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { readDist } from "./pages";

const doc = (file: string) => new DOMParser().parseFromString(readDist(file), "text/html");
const mainText = (file: string) => (doc(file).querySelector("main")?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("/sponsors/ Charter and 2027 Underwriting", () => {
  const page = doc("sponsors/index.html");
  const main = page.querySelector("main")!;
  const text = mainText("sponsors/index.html");

  it("renders unique #rate-karma, #charter, #underwriting, and underwriters showcase", () => {
    expect(page.querySelectorAll("#rate-karma")).toHaveLength(1);
    expect(main.querySelector("#charter")).not.toBeNull();
    expect(main.querySelector("#underwriting")).not.toBeNull();
    expect(main.querySelector("[data-underwriters-showcase]")).not.toBeNull();
  });

  it("documents all 4 initiative pools, $200,000 target, 25% cap, IRC §513(i), and 501(c)(4) firewall", () => {
    expect(text).toContain("Open State Open-Weight Compute & Founder Perks");
    expect(text).toContain("$75,000");
    expect(text).toContain("7-Region Community Ops");
    expect(text).toContain("$50,000");
    expect(text).toContain("Open-Source Ecosystem Tools");
    expect(text).toContain("$40,000");
    expect(text).toContain("Boulder Startup Week & Glider Community Programs");
    expect(text).toContain("$35,000");
    expect(text).toContain("$200,000");
    expect(text).toContain("25% diversification cap");
    expect(text).toContain("IRC §513(i)");
    expect(text).toContain("Treas. Reg. §1.513-4");
    expect(text).toContain("IRC §170");
    expect(text).toContain("Colorado Compute");
    expect(text).toContain("501(c)(4)");
    expect(text).toContain("past_year_sponsored_usd");
    expect(text).toContain("in_kind_value_usd");
    expect(text).toContain("2027 annual budget addendum in progress");
  });

  it("keeps Core-register UI with zero keeper art in main and sequential headings", () => {
    expect(main.querySelectorAll("[data-portrait], [data-art], .hall-seal, img[src*='/art/brand/']")).toHaveLength(0);
    const levels = [...main.querySelectorAll("h1, h2, h3, h4")].map((h) => Number(h.tagName[1]));
    levels.forEach((level, i) => {
      if (i > 0) expect(level - levels[i - 1]!, `h${level} after h${levels[i - 1]}`).toBeLessThanOrEqual(1);
    });
  });

  it("satisfies Decision 17, non-election, Colorado spelling, and dash rules", () => {
    expect(text.toLowerCase()).not.toContain("investor");
    expect(text).not.toContain("\u2014");
    expect(text).not.toContain(" \u2013 ");
    expect(text).not.toMatch(/\bCO\b/);
    const forbidden = ["vo" + "te", "vot" + "ing", "vot" + "er", "ball" + "ot", "elec" + "tion", "candi" + "date", "endor" + "se"];
    expect(text.toLowerCase()).not.toMatch(new RegExp(`\\b(?:${forbidden.join("|")})\\b`));
  });

  it("passes axe-core structure and ARIA checks", { timeout: 30_000 }, async () => {
    document.documentElement.innerHTML = page.documentElement.innerHTML;
    for (const { name, value } of page.documentElement.attributes) document.documentElement.setAttribute(name, value);
    const results = await axe.run(document, { iframes: false, rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
