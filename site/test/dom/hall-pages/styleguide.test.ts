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
  contrast: { fg: string; bg: string; min: number }[];
};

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

describe("/styleguide/ Phase 1 gate entries (Z1)", () => {
  const fullTokens = parse(readFileSync(path.join(SITE_DIR, "..", "01_doctrine/brand_tokens.yaml"), "utf8")) as {
    color: Record<string, string>;
  };
  const regionTokenNames = Object.keys(fullTokens.color).filter((name) => name.startsWith("region-"));

  it("lists all 7 region fills under Regions and none under Other", () => {
    const headings = [...doc.querySelectorAll("h3")];
    const regionsHeading = headings.find((h) => h.textContent?.trim() === "Regions, each a fill with its ink");
    expect(regionsHeading).toBeTruthy();
    const regionText = regionsHeading?.nextElementSibling?.textContent ?? "";
    expect(regionTokenNames).toHaveLength(7);
    for (const name of regionTokenNames) {
      expect(regionText).toContain(name);
    }
    const otherHeading = headings.find((h) => h.textContent?.trim() === "Other");
    const otherText = otherHeading?.nextElementSibling?.textContent ?? "";
    for (const name of regionTokenNames) {
      expect(otherText).not.toContain(name);
    }
  });

  it("renders RegionChip, StatTile, ExploreTile, AskAi, and all 3 Rive keepers with AI disclosures", () => {
    const phase1 = doc.getElementById("phase-1")?.closest("section");
    expect(phase1).toBeTruthy();
    expect(phase1!.querySelectorAll(".region-chip").length).toBeGreaterThanOrEqual(3);
    expect(phase1!.querySelectorAll(".stat[data-reveal]").length).toBeGreaterThanOrEqual(1);
    expect(phase1!.querySelectorAll(".explore[data-reveal]").length).toBeGreaterThanOrEqual(2);

    const ask = phase1!.querySelector("[data-ask-ai]");
    expect(ask).toBeTruthy();
    expect(ask!.querySelector("[data-ask-copy]")?.textContent?.trim()).toBe("Copy prompt");
    expect(ask!.querySelector('a[href="/connect/"]')).toBeTruthy();

    const scenes = [...phase1!.querySelectorAll("[data-rive-canvas]")].map((el) => el.getAttribute("data-rive-scene"));
    expect(scenes).toEqual(["keeper-communitas", "keeper-resourcus"]);
    expect(phase1!.textContent).toContain("Guildalf and Resourcus are Colorado Startups Hero Agents");
  });
});

describe("/styleguide/ Phase 2 gate entries (Z2)", () => {
  it("renders Tallies, WelcomeDesk, AgentCards with AI disclosures, and Phase 2 routes", () => {
    const phase2 = doc.getElementById("phase-2")?.closest("section");
    expect(phase2).toBeTruthy();
    expect(phase2!.classList.contains("section--lit")).toBe(true);

    expect(phase2!.querySelectorAll(".tallies__table tbody tr").length).toBe(4);
    expect(phase2!.querySelectorAll(".tallies__table thead th[data-region]").length).toBe(3);

    const desk = phase2!.querySelector(".welcome-desk");
    expect(desk).toBeTruthy();
    expect(desk!.getAttribute("data-compact")).toBe("false");

    const agents = [...phase2!.querySelectorAll("[data-agent]")];
    expect(agents.length).toBe(2);
    for (const card of agents) {
      expect(card.querySelector("[data-disclosure]")?.textContent).toContain("Hero Agent");
    }

    for (const href of ["/join/slack/", "/founders/", "/ecosystem-canvas/", "/agents/", "/ask/"]) {
      expect(phase2!.querySelector(`a[href="${href}"]`), href).toBeTruthy();
    }
  });
});

describe("/styleguide/ Phase 3 gate entries (Z3)", () => {
  it("renders hero-golden RiveCanvas, credits Calculator, Phase 3 routes, and AI disclosure", () => {
    const phase3 = doc.getElementById("phase-3")?.closest("section");
    expect(phase3).toBeTruthy();
    expect(phase3!.classList.contains("section--band")).toBe(true);

    const heroRive = phase3!.querySelector('[data-rive-canvas][data-rive-scene="hero-golden"]');
    expect(heroRive).toBeTruthy();

    expect(phase3!.querySelector("[data-calc-list]")).toBeTruthy();
    expect(phase3!.querySelector("h4#calc-title")).toBeTruthy();
    expect(phase3!.querySelector('a[href="/startup-credits/#individual-offers"]')).toBeTruthy();
    expect(phase3!.querySelector('a[href^="/startup-credits/#p-"]')).toBeTruthy();
    expect(phase3!.querySelector('a[href="#individual-offers"]')).toBeNull();
    expect(phase3!.querySelector('a[href^="#p-"]')).toBeNull();
    expect(phase3!.querySelector('ul.calc__list[role="list"]')).toBeTruthy();

    for (const href of ["/perks/", "/startup-credits/", "/leaderboards/", "/event-calendar/", "/connect/", "/agents/", "/credits/"]) {
      expect(phase3!.querySelector(`a[href="${href}"]`), href).toBeTruthy();
    }
    expect(phase3!.textContent).toContain("Perkules, Calendriel, Resourzeus, and Leaderbeard are Colorado Startups Hero Agents");
  });
});
