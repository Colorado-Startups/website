import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { contentPages, readDist, SITE_DIR } from "./pages";

// The footer's colophon carries the LTX-2.5 AI-art notice on every page
// (.claude/rules/ai-disclosure.md; art/licenses/duties.md). Hero Agents are
// disclosed on the surfaces where they appear, not listed in the footer.
// This test checks every built page so a dropped notice, a returning .ai-note
// callout, or stray keeper names from data/team/dwarves.yaml fail the build.
// Run `npm run build` first.

const keepers = parse(readFileSync(path.join(SITE_DIR, "..", "data/team/dwarves.yaml"), "utf8")) as { name: string }[];
const NAMES = keepers.map((k) => k.name);
const REQUIRED = "Site art is AI-generated.";
const FORBIDDEN_LINE = "are Colorado Startups Hero Agents";

/** What is wrong with a page's footer disclosure; empty when it is whole. */
export function footerDisclosureProblems(html: string, names: readonly string[]): string[] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const problems: string[] = [];
  const notes = doc.querySelectorAll(".site-footer .ai-note");
  if (notes.length !== 0) problems.push(`expected no footer .ai-note, found ${notes.length}`);
  const copyrights = doc.querySelectorAll(".site-footer .copyright");
  if (copyrights.length !== 1) {
    problems.push(`expected one footer copyright note, found ${copyrights.length}`);
  } else {
    const copyrightText = (copyrights[0].textContent ?? "").replace(/\s+/g, " ").trim();
    if (!copyrightText.includes(REQUIRED)) problems.push(`missing "${REQUIRED}"`);
  }
  const footerText = (doc.querySelector(".site-footer")?.textContent ?? "").replace(/\s+/g, " ").trim();
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b${escaped}\\b`).test(footerText)) problems.push(`unexpected keeper name in footer: ${name}`);
  }
  if (footerText.includes(FORBIDDEN_LINE)) problems.push(`unexpected "${FORBIDDEN_LINE}" in footer`);
  return problems;
}

describe("footerDisclosureProblems", () => {
  const footer = (copyright: string, extra = "") =>
    `<footer class="site-footer">${extra}<p class="meta copyright">${copyright}</p></footer>`;

  it("passes a clean colophon without .ai-note or keeper names (known clean)", () => {
    expect(footerDisclosureProblems(footer("© Colorado Startups, Ltd. · Site art is AI-generated."), ["Ann", "Bo"])).toEqual([]);
  });

  it("flags a missing copyright note, a returning .ai-note, missing art label, and keeper names (known bad)", () => {
    expect(footerDisclosureProblems("<footer class='site-footer'></footer>", ["Ann"])).toEqual([
      "expected one footer copyright note, found 0",
    ]);
    expect(
      footerDisclosureProblems(
        footer("© Colorado Startups, Ltd.", '<p class="ai-note">Ann and Bo are Colorado Startups Hero Agents. The art is AI-generated.</p>'),
        ["Ann", "Bo"],
      ),
    ).toEqual([
      "expected no footer .ai-note, found 1",
      'missing "Site art is AI-generated."',
      "unexpected keeper name in footer: Ann",
      "unexpected keeper name in footer: Bo",
      'unexpected "are Colorado Startups Hero Agents" in footer',
    ]);
  });

  it("flags the old label, which covered only the characters (known bad)", () => {
    expect(footerDisclosureProblems(footer("© Colorado Startups, Ltd. · Character art is AI-assisted."), ["Ann", "Bo"])).toEqual([
      'missing "Site art is AI-generated."',
    ]);
  });
});

describe("the footer AI-art notice on every built page", () => {
  it("loads keeper names from dwarves.yaml", () => {
    expect(NAMES.length).toBeGreaterThan(0);
  });

  for (const page of contentPages()) {
    it(`${page.route} discloses AI-generated art in the colophon without naming keepers`, () => {
      expect(footerDisclosureProblems(page.html, NAMES)).toEqual([]);
    });
  }
});

describe("pages mentioning keepers disclose them outside the footer", () => {
  const mainText = (rel: string) => {
    const doc = new DOMParser().parseFromString(readDist(rel), "text/html");
    return (doc.querySelector("main")?.textContent ?? "").replace(/\s+/g, " ").trim();
  };

  it("labels Resourcus inline on /search/", () => {
    expect(mainText("search/index.html")).toMatch(/ask Resourcus\s*\(a Hero Agent\)/);
  });

  it("labels Guildalf inline on /contributors/", () => {
    expect(mainText("contributors/index.html")).toContain("via Guildalf, a Hero Agent");
  });

  it("labels Guildalf inline on /links/", () => {
    expect(mainText("links/index.html")).toContain("via Guildalf, a Hero Agent");
  });

  it("labels Resourcus inline on /", () => {
    expect(mainText("index.html")).toMatch(/ask Resourcus\s*\(a Hero Agent\)/i);
  });

  it("labels Resourcus inline on /community/", () => {
    expect(mainText("community/index.html")).toMatch(/Ask Resourcus in Startup Resources\s*\(a Hero Agent\)/);
  });

  it("labels Resourcus inline on /get-involved/", () => {
    expect(mainText("get-involved/index.html")).toContain("coordinate with Resourcus, a Hero Agent");
  });
});
