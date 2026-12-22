// /styleguide/ over the built site (run `npm run build` first; test:content
// does). #254: a 3:1 pairing is a UI color, so its sample is a shape with no
// text, and axe no longer scores a border color as text. #253: the link sample
// keeps the space before its link.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { readDist, SITE_DIR } from "../pages";

const doc = new DOMParser().parseFromString(readDist("styleguide/index.html"), "text/html");
const tokens = parse(readFileSync(path.join(SITE_DIR, "..", "01_doctrine/brand_tokens.yaml"), "utf8")) as {
  color: Record<string, string>;
  contrast: { fg: string; bg: string; min: number }[];
};
const dwarves = parse(readFileSync(path.join(SITE_DIR, "..", "data/team/dwarves.yaml"), "utf8")) as {
  id: string;
  disclosure: string;
}[];
const guildalf = dwarves.find((k) => k.id === "communitas")!;

describe("/styleguide/ contrast table (#254)", () => {
  const rows = [...doc.querySelectorAll(".sg-contrast tbody tr")];

  it("has one row per pairing in brand_tokens.yaml", () => {
    expect(rows).toHaveLength(tokens.contrast.length);
  });

  it("shows text pairings as Aa and border and focus pairings as a shape with no text", () => {
    rows.forEach((row, i) => {
      const pairing = tokens.contrast[i]!;
      const sample = row.querySelector(".sg-sample")!;
      const label = `${pairing.fg} on ${pairing.bg}`;
      if (pairing.min === 3) {
        expect(sample.hasAttribute("data-ui-sample"), label).toBe(true);
        expect(sample.textContent?.trim(), label).toBe("");
      } else {
        expect(sample.textContent?.trim(), label).toBe("Aa");
      }
    });
  });
});

describe("/styleguide/ light-only contrast tables", () => {
  it("renders no night contrast table", () => {
    expect(doc.querySelectorAll(".sg-contrast-night")).toHaveLength(0);
  });
});

describe("/styleguide/ type samples (#253)", () => {
  it("keeps the space before the link sample", () => {
    expect(doc.body.textContent?.replace(/\s+/g, " ")).toContain("Links look like this");
  });
});

describe("/styleguide/ 7-region swatches and Phase 1 showcase (Z1)", () => {
  it("groups all 7 region fills and inks under Regions without spilling into Other", () => {
    const headings = [...doc.querySelectorAll("h3")];
    const regionsHeading = headings.find((h) => h.textContent?.trim() === "Regions, each a fill with its ink");
    expect(regionsHeading).toBeTruthy();
    const listText = regionsHeading!.nextElementSibling?.textContent ?? "";
    const regionTokens = Object.keys(tokens.color).filter((k) => k.startsWith("region-") || k.startsWith("on-region-"));
    expect(regionTokens).toHaveLength(14);
    for (const token of regionTokens) {
      expect(listText, token).toContain(token);
    }
    const otherHeading = headings.find((h) => h.textContent?.trim() === "Other");
    const otherText = otherHeading?.nextElementSibling?.textContent ?? "";
    expect(otherText).not.toContain("region-");
  });

  it("renders Phase 1 components and Guildalf's lazy Rive keeper with disclosure", () => {
    const section = doc.getElementById("phase-1")?.closest("section");
    expect(section).toBeTruthy();
    expect(section!.classList.contains("section--band")).toBe(true);
    expect(section!.querySelector(".stat")).toBeTruthy();
    expect(section!.querySelector(".explore")).toBeTruthy();
    expect(section!.querySelector(".region-chip")).toBeTruthy();
    expect(section!.querySelector("[data-ask-ai]")).toBeTruthy();
    expect(section!.querySelector('[data-rive-scene="keeper-communitas"]')).toBeTruthy();
    expect(section!.textContent?.replace(/\s+/g, " ")).toContain(guildalf.disclosure);
  });
});
