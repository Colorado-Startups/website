// The /contribute/ page's words and its switch. These tests read the data and
// the route file; the dom tests read the built page.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import openPerks from "../../../../data/perks/open-perks.json";
import {
  CONTRIBUTE_INTRO,
  CONTRIBUTE_LIVE,
  contributePaths,
  CONTRIBUTING_URL,
  DISCUSSIONS_URL,
  FLOW,
  GOOD_FIRST_ISSUES_URL,
  OPEN_SOURCE_REPOS,
  REPO_URL,
  REVIEW_ROWS,
} from "../../../src/components/info/contribute";

const ROUTE = readFileSync(new URL("../../../src/pages/contribute/[...path].astro", import.meta.url), "utf8");
const copy = [CONTRIBUTE_INTRO, ...FLOW.flatMap((s) => [s.title, s.body]), ...REVIEW_ROWS.flatMap((r) => [r.change, r.merges]), ROUTE].join(" ");

describe("/contribute/ switch", () => {
  it("is on: the public repo takes contributions since 2026-11-12", () => {
    expect(CONTRIBUTE_LIVE).toBe(true);
  });

  it("builds no page while off, and the one /contribute/ page when on", () => {
    expect(contributePaths(false)).toEqual([]);
    expect(contributePaths(true)).toEqual([{ params: { path: undefined } }]);
  });
});

describe("/contribute/ copy", () => {
  it("uses no volunteer, paid or hiring wording (decision 44)", () => {
    expect(copy).not.toMatch(/\b(volunteer\w*|paid|pay|salary|stipend|hiring|hire|job|jobs)\b/i);
  });

  it("calls every AI reviewer an AI agent", () => {
    expect(copy).toMatch(/AI agents? review/);
    expect(copy).not.toMatch(/\bbots?\b/i);
  });

  it("says a merge deploys directly to coloradostartups.org", () => {
    expect(FLOW.at(-1)?.body).toMatch(/coloradostartups\.org/);
    expect(copy).not.toMatch(/30 minutes|soak/i);
  });

  it("links only to the public repo", () => {
    for (const url of [DISCUSSIONS_URL, GOOD_FIRST_ISSUES_URL, CONTRIBUTING_URL]) expect(url.startsWith(`${REPO_URL}/`)).toBe(true);
    expect(REPO_URL).toBe("https://github.com/Colorado-Startups/website");
  });

  it("has no em dash or spaced en dash", () => {
    expect(copy).not.toMatch(/—| – /);
  });

  it("reconciles the open perks count from data/perks/open-perks.json with the 52 upstream programs", () => {
    const perksRow = OPEN_SOURCE_REPOS.flatMap((g) => g.repos).find((r) => r.name === "perks");
    expect(perksRow).toBeDefined();
    expect(perksRow?.role).toContain(`${openPerks.length} open perks on /perks/`);
    expect(perksRow?.role).toContain("52 total programs in Colorado-Startups/perks");
    expect(perksRow?.role).not.toMatch(/\u2014| \u2013 /);
  });

  it("matches live active resource and investor firm counts from data/", () => {
    const dataDir = fileURLToPath(new URL("../../../../data", import.meta.url));
    const resourcesDir = join(dataDir, "resources");
    let activeResources = 0;
    for (const entry of readdirSync(resourcesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      for (const file of readdirSync(join(resourcesDir, entry.name))) {
        if (!file.endsWith(".yaml")) continue;
        const doc = parse(readFileSync(join(resourcesDir, entry.name, file), "utf8")) as { status?: string };
        if ((doc.status ?? "active") === "active") activeResources += 1;
      }
    }
    const investorFirms = readdirSync(join(dataDir, "investors", "firms")).filter((f) => f.endsWith(".yaml")).length;
    const repos = OPEN_SOURCE_REPOS.flatMap((g) => g.repos);
    expect(repos).toHaveLength(50);
    expect(CONTRIBUTE_INTRO).toContain("50 active public open-source repos");
    expect(repos.find((r) => r.name === "resources")?.role).toContain(`${activeResources} active`);
    expect(repos.find((r) => r.name === "investor-leaderboard")?.role).toContain(`${investorFirms} Colorado investor firms`);
  });
});
