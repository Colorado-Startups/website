// Step A6a: lib/agents/agents.ts, the data behind /agents/, against its
// sources (test/agents-source.ts reads them off disk). Every disclosure is
// its source's to the character, every brand character with agents_page: true
// has a README entry, and every install path names Claude or OpenCode only
// (01_doctrine/ai_recommend.yaml). test/dom/agents.test.ts checks the built page.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import YAML from "yaml";

import {
  type Character,
  cardAlt,
  INSTALL_APPS,
  KEEPER_HOMES,
  KEEPERS,
  PROJECT_AGENTS,
  PROJECT_README,
  projectAgents,
  SITE_AGENTS,
  siteAgents,
} from "../../../src/lib/agents/agents";
import { disclosureProblems, REPO, SHOWN_CHARACTERS, SOURCE_CHARACTERS, SOURCE_KEEPERS } from "../../agents-source";

const recommend = YAML.parse(readFileSync(path.join(REPO, "01_doctrine/ai_recommend.yaml"), "utf8")) as {
  recommend: { name: string; covers: string[] }[];
};
const lock = JSON.parse(readFileSync(path.join(REPO, "brand.lock.json"), "utf8")) as { tag: string; files: Record<string, string> };

describe("disclosureProblems", () => {
  const want = [{ name: "Ann", disclosure: "Ann is a Hero Agent run by Colorado Startups." }];

  it("passes a word-for-word copy (known clean)", () => {
    expect(disclosureProblems([{ name: "Ann", disclosure: "Ann is a Hero Agent run by Colorado Startups." }], want)).toEqual([]);
  });

  it("flags a line one character off, a missing agent and an extra one (known bad)", () => {
    expect(disclosureProblems([{ name: "Ann", disclosure: "Ann is a Hero Agent run by Colorado Startups" }], want)).toEqual([
      'Ann: shows "Ann is a Hero Agent run by Colorado Startups", source says "Ann is a Hero Agent run by Colorado Startups."',
    ]);
    expect(disclosureProblems([{ name: "Bo", disclosure: "x" }], want)).toEqual(["Ann: not shown", "Bo: not in the sources"]);
  });
});

describe("the brand release behind the projects", () => {
  it("is pulled at v4.4.0 or later (or pinned 40-hex commit), with brand.json locked", () => {
    expect(lock.tag).toMatch(/^(?:v(?:4\.(?:[4-9]|\d{2,})|[5-9]|\d{2,})\.|[0-9a-f]{40}$)/);
    expect(Object.keys(lock.files)).toContain("dist/brand.json");
  });
});

describe("On this site: the keepers", () => {
  it("lists every keeper in dwarves.yaml, in file order", () => {
    expect(SITE_AGENTS.map((a) => a.id)).toEqual(SOURCE_KEEPERS.map((k) => k.id));
    expect(KEEPERS.map((k) => k.id)).toEqual(SOURCE_KEEPERS.map((k) => k.id));
  });

  it("carries each keeper's disclosure word for word", () => {
    expect(disclosureProblems(SITE_AGENTS, SOURCE_KEEPERS)).toEqual([]);
  });

  it("gives each keeper a place on this site and alt text that says Hero Agent", () => {
    for (const a of SITE_AGENTS) {
      expect(a.where.href, a.id).toMatch(/^\/[a-z-]+\/$/);
      expect(a.alt, a.id).toContain("Hero Agent");
    }
  });

  it("stops the build for a keeper with no place on the site (known bad)", () => {
    expect(() => siteAgents(KEEPERS, { ...KEEPER_HOMES, resourcus: undefined as never })).toThrow(/resourcus/);
  });
});

describe("In your own AI tool: the projects", () => {
  it("shows exactly the characters the brand flags agents_page: true, in brand order", () => {
    expect(PROJECT_AGENTS.map((a) => a.name)).toEqual(SHOWN_CHARACTERS.map((c) => c.name));
    expect(PROJECT_AGENTS.map((a) => a.name)).toEqual(["Linken", "Legallas", "Webseidon", "Guildalf", "Assistwen", "Perkules", "Calendriel", "Knowstor", "Leaderbeard", "Gameia"]);
  });

  it("keys project agent ids by repo slug so Knowstor preserves /agents/#resourzeus", () => {
    for (const a of PROJECT_AGENTS) {
      expect(a.id, a.name).toBe(a.repo.split("/")[1]!.toLowerCase());
    }
    const knowstor = PROJECT_AGENTS.find((a) => a.name === "Knowstor");
    expect(knowstor?.id).toBe("resourzeus");
  });

  it("carries each project's disclosure word for word", () => {
    expect(disclosureProblems(PROJECT_AGENTS, SHOWN_CHARACTERS)).toEqual([]);
  });

  it("includes Legallas once the brand sets agents_page: true", () => {
    const legallas = SOURCE_CHARACTERS.find((c) => c.name === "Legallas");
    expect(legallas, "brand.json still names Legallas").toBeDefined();
    expect(legallas!.agents_page).toBe(true);
    expect(PROJECT_AGENTS.map((a) => a.name)).toContain("Legallas");
    expect(Object.keys(PROJECT_README)).toContain(legallas!.repo);
  });

  it("stops the build for a flagged character with no README entry (known bad)", () => {
    const { "Colorado-Startups/legallas": _removed, ...withoutLegallas } = PROJECT_README;
    expect(() => projectAgents(SHOWN_CHARACTERS, withoutLegallas, () => true)).toThrow(/Legallas/);
  });

  it("stops the build for a card the lock does not pull (known bad)", () => {
    expect(() => projectAgents(SHOWN_CHARACTERS, PROJECT_README, () => false)).toThrow(/not pulled/);
  });

  it("links each project's own repo, and shows its brand card with alt text that says Hero Agent", () => {
    for (const a of PROJECT_AGENTS) {
      expect(a.repoUrl, a.name).toBe(`https://github.com/${SHOWN_CHARACTERS.find((c) => c.name === a.name)!.repo}`);
      expect(Object.keys(lock.files), a.name).toContain(`dist/social/${a.card.slice("brand/".length)}.jpg`);
      expect(a.cardAlt, a.name).toContain("Hero Agent");
      expect(a.cardAlt).toBe(cardAlt(SHOWN_CHARACTERS.find((c) => c.name === a.name)!));
    }
  });
});

describe("install paths", () => {
  const allowed = recommend.recommend.flatMap((r) => [r.name, ...r.covers]);

  it("names only apps that ai_recommend.yaml lets the site offer", () => {
    for (const app of INSTALL_APPS) expect(allowed, app).toContain(app);
    for (const a of PROJECT_AGENTS) for (const p of a.install) expect(INSTALL_APPS, a.name).toContain(p.app);
  });

  it("points each path's steps at the project's own repo", () => {
    for (const a of PROJECT_AGENTS) {
      expect(a.install.length, a.name).toBeGreaterThan(0);
      for (const p of a.install) {
        expect(p.steps.startsWith(`${a.repoUrl}#`), `${a.name}: ${p.steps}`).toBe(true);
      }
    }
  });
});
