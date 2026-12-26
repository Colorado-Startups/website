import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { VISITOR_KINDS, WAYS_IN, WelcomeRouteSchema } from "@cs/shared";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { deskSteps, FOUNDER_KINDS } from "../../../src/lib/communitas/route";
import { SYSTEM_PROMPT } from "../../../worker/resourcus/prompt";

// L10's founder-first contract (decisions 46 and 49). The L5 tests hold
// the desk's hard rules. These hold the direction: founders first, the wider
// startup community second. They check
// structure and rules, not wording, so copy edits stay cheap.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const routes = (parse(read("data/communitas/routes.yaml")) as unknown[]).map((r) => WelcomeRouteSchema.parse(r));
const slack = parse(read("data/communitas/slack.yaml")) as { welcome: { lines: string[] }; help: { lines: string[] } };
const threads = parse(read("data/communitas/threads.yaml")) as { id: string; body: string }[];

describe("the welcome desk doors", () => {
  it("run founders first, then the startup community, then everyone else", () => {
    expect([...VISITOR_KINDS]).toEqual([
      "idea",
      "building",
      "hiring",
      "talent",
      "investing",
      "service-provider",
      "student",
      "curious",
    ]);
    expect([...FOUNDER_KINDS]).toEqual(VISITOR_KINDS.slice(0, 3));
  });

  it("are listed in routes.yaml in door order", () => {
    expect(routes.map((r) => r.id)).toEqual([...VISITOR_KINDS]);
  });

  it("name the talent and investing doors in the lane contract's words", () => {
    const label = (id: string) => routes.find((r) => r.id === id)?.label;
    expect(label("talent")).toBe("I want to work at a startup");
    expect(label("investing")).toBe("I invest in or lend to startups");
  });

  it("offer the founders forum on every founder door, beside a step a founder can take today", () => {
    for (const visitor of FOUNDER_KINDS) {
      const hrefs = deskSteps(visitor, routes).map((s) => s.href);
      expect(hrefs, visitor).toContain(WAYS_IN.discourse);
      expect(hrefs.filter((h) => h !== WAYS_IN.discourse).length, visitor).toBeGreaterThanOrEqual(1);
    }
  });

  it("keep the founders forum off every other door", () => {
    for (const visitor of VISITOR_KINDS.filter((k) => !FOUNDER_KINDS.includes(k))) {
      expect(deskSteps(visitor, routes).map((s) => s.href), visitor).not.toContain(WAYS_IN.discourse);
    }
  });
});

describe("Communitas in Slack", () => {
  it("speaks to founders before anyone else in the welcome DM", () => {
    const text = slack.welcome.lines.join(" ");
    const founders = text.search(/founder/i);
    expect(founders).toBeGreaterThanOrEqual(0);
    for (const other of [/service provider/i, /talent/i, /investor/i]) {
      const at = text.search(other);
      if (at >= 0) expect(founders, String(other)).toBeLessThan(at);
    }
  });

  it("addresses founders in every weekly opener", () => {
    for (const t of threads) expect(t.body, t.id).toMatch(/\bfounders?\b/i);
  });
});

describe("founder-first lines outside the desk", () => {
  it("Resourcus's scope sentence names founders first", () => {
    expect(SYSTEM_PROMPT).toContain("You help founders and the people who back them find Colorado startup resources");
  });

  it("the privacy notice opens with the founder-first positioning", () => {
    expect(read("data/legal/privacy.md")).toContain(
      "runs this website for a community of entrepreneurs building companies in Colorado",
    );
  });
});
