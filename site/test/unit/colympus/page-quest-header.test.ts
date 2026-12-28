import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  HERO_AGENT_SPECS,
  resolvePageQuestHeader,
} from "../../../src/lib/colympus/page-quest-header";
import { QUEST_CATALOG } from "../../../src/lib/community/quests-catalog";

const REPO = path.resolve(__dirname, "../../../..");
const CATALOG_IDS = new Set(QUEST_CATALOG.map((q) => q.id));
const FORBIDDEN_ELECTION_RE = /\b(?:vote|voting|voter|ballot|election|candidate|endorse)\b/i;
const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;

const ALL_ROUTES = [
  "/leaderboards/",
  "/startups/",
  "/leaderboard/",
  "/leaderboard/acme/",
  "/investors/",
  "/investors/rate/",
  "/angel-investors/",
  "/angel-investors/jane-doe/",
  "/sponsors/",
  "/sponsor-leaderboard/",
  "/sponsor-leaderboard/rate/",
  "/mentors/",
  "/economic-development/",
  "/contributors/",
  "/contribute/",
  "/regions/",
  "/regions/photon-mountain/",
  "/map/",
  "/ecosystem-canvas/",
  "/ecosystem-canvas/category/funding/",
  "/guides/",
  "/guides/startup-credits/",
  "/perks/",
  "/perks/cloudflare/",
  "/event-calendar/",
  "/event-calendar/submit/",
  "/founders/",
  "/founders/waitlist/thanks/",
  "/community/",
  "/join/slack/",
  "/links/",
  "/dispatches/",
  "/newsletter/",
  "/get-featured/",
  "/account/",
  "/login/",
  "/oauth/authorize/",
  "/directory/",
  "/get-involved/",
  "/team/",
  "/data/",
  "/ask/",
  "/search/",
  "/colympus/",
  "/agents/",
  "/download/",
  "/privacy/",
  "/terms/",
  "/code-of-conduct/",
  "/credits/",
  "/support/",
  "/contact/",
  "/404",
  "/styleguide/",
  "/unknown-future-page/",
] as const;

describe("resolvePageQuestHeader", () => {
  it("verifies all 10 Hero Agent 3D GLB and avatar assets exist on disk", () => {
    const specs = Object.values(HERO_AGENT_SPECS);
    expect(specs).toHaveLength(10);
    for (const agent of specs) {
      expect(existsSync(path.join(REPO, "site/public", agent.modelUrl)), agent.modelUrl).toBe(true);
      expect(existsSync(path.join(REPO, "site/public", agent.posterSrc)), agent.posterSrc).toBe(true);
      expect(existsSync(path.join(REPO, "site/public", agent.avatarSmallSrc)), agent.avatarSmallSrc).toBe(true);
    }
  });

  it("maps every route category to valid quest catalog IDs and clean Colorado copy", () => {
    for (const route of ALL_ROUTES) {
      const spec = resolvePageQuestHeader(route);
      expect(spec.verification, route).not.toBe("self_report");
      if (spec.questId) {
        expect(CATALOG_IDS.has(spec.questId), `${route} -> ${spec.questId}`).toBe(true);
        expect(spec.verification, `${route} -> ${spec.questId}`).toBe("server_action");
      }
      const copy = [
        spec.badge,
        spec.questTitle,
        spec.promptLine,
        spec.questTask,
        spec.questWhy,
        spec.reward,
        spec.ctaLabel,
        spec.disclosure,
      ].join(" ");
      expect(copy, `${route} em/en dash`).not.toMatch(/—| – /);
      expect(copy, `${route} CO abbrev`).not.toMatch(/\bCO\b/);
      expect(copy, `${route} election word`).not.toMatch(FORBIDDEN_ELECTION_RE);
      expect(copy, `${route} email`).not.toMatch(EMAIL_RE);
      expect(spec.disclosure, `${route} disclosure`).toContain("Hero Agent");
    }
  });

  it("enforces Decision 17 (zero 'investor' word) on /startups/, /sponsors/, /sponsor-leaderboard/, and default fallback", () => {
    for (const route of ["/startups/", "/leaderboard/", "/sponsors/", "/sponsor-leaderboard/", "/404", "/unknown/"]) {
      const spec = resolvePageQuestHeader(route);
      const copy = [
        spec.badge,
        spec.questTitle,
        spec.promptLine,
        spec.questTask,
        spec.questWhy,
        spec.reward,
        spec.ctaLabel,
        spec.disclosure,
      ]
        .join(" ")
        .toLowerCase();
      expect(copy, route).not.toContain("investor");
    }
  });

  it("normalizes query strings, hashes, .html suffixes, and trailing slashes", () => {
    const a = resolvePageQuestHeader("/leaderboards?tab=all#compare");
    const b = resolvePageQuestHeader("/leaderboards/index.html");
    const c = resolvePageQuestHeader("leaderboards");
    expect(a.routeKey).toBe("leaderboards");
    expect(b.routeKey).toBe("leaderboards");
    expect(c.routeKey).toBe("leaderboards");
    expect(a.questId).toBe("explore_leaderboards");
    expect(a.keeper.slug).toBe("leaderbeard");
  });

  it("includes legal disclaimer disclosure on Legallas governance routes", () => {
    for (const route of ["/privacy/", "/terms/", "/code-of-conduct/", "/credits/"]) {
      const spec = resolvePageQuestHeader(route);
      expect(spec.keeper.slug, route).toBe("legallas");
      expect(spec.questId, route).toBeUndefined();
      expect(spec.disclosure, route).toBe("Legallas · Hero Agent (not a lawyer or law firm)");
    }
  });
});
