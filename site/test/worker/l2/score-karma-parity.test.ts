// Worker-level end-to-end tests for April 2027 verified Startup Leaderboard
// scoring boundaries (Pillar 1) and live World Impact Karma parity (Pillar 2).
import {
  BAYESIAN_MIN_RATINGS,
  BAYESIAN_PRIOR_MEAN,
  INVESTOR_DECAY_HALF_LIFE_MONTHS,
  INVESTOR_RATING_MIN_PUBLIC,
  NominationSchema,
  STARTUP_CRITERIA,
  bayesianScore,
  tierForTargetScore,
  weightedScore,
} from "@cs/shared";
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import { activityScore, rankNominees } from "../../../src/lib/leaderboard/score";
import { server } from "../server";
import { turnstilePasses } from "./handlers";

const ORIGIN = "https://coloradostartups.org";

let ipSeq = 0;
const nextIp = () => `198.51.100.${++ipSeq}`;

function buildNominationForm(overrides: Record<string, string>): FormData {
  const form = new FormData();
  const base: Record<string, string> = {
    legal_name: "Example Co",
    company_website: "https://example.com",
    hq_city: "Boulder",
    hq_county: "Boulder",
    founded_year: "2020",
    private_independent_for_profit: "on",
    reporting_year: "2026",
    high_comp_employees_over_220k: "1",
    fte_headcount: "10",
    sector: "Software",
    contact_name: "Sam Founder",
    contact_email: "sam@example.com",
    consent_to_publish: "on",
    attestation: "on",
    ts: String(Date.now() - 10_000),
    "cf-turnstile-response": "token",
    return_to: "/leaderboard/nominate/",
    ...overrides,
  };
  for (const [k, v] of Object.entries(base)) form.append(k, v);
  return form;
}

async function seedStartupRating(targetId: string, raterIdx: number, scorePerCriterion: number, updatedAt: string) {
  const scores = Object.fromEntries(STARTUP_CRITERIA.map((c) => [c.id, scorePerCriterion]));
  const weighted = weightedScore(STARTUP_CRITERIA, scores);
  const raterHash = `parity-${targetId}-${raterIdx}`;
  await env.DB.prepare(
    "INSERT INTO fan_ratings (edition, target_type, target_id, rater_hash, scores_json, weighted_score, created_at, updated_at) VALUES (?, 'startup', ?, ?, ?, ?, ?, ?)",
  )
    .bind("2026", targetId, raterHash, JSON.stringify(scores), weighted, updatedAt, updatedAt)
    .run();
}

describe("Worker scoring boundaries and Karma/score parity", () => {
  beforeEach(async () => {
    await env.DB.prepare("DELETE FROM nominations").run();
    await env.DB.prepare("DELETE FROM fan_ratings").run();
  });

  it("ranks D1 nominations via activityScore() across floor, Startup/Growth boundary, and FTE tie-breaks", async () => {
    server.use(turnstilePasses());

    const submissions = [
      { legal_name: "Zero Qualified Co", high_comp_employees_over_220k: "0", fte_headcount: "80" },
      { legal_name: "Startup Lower Co", high_comp_employees_over_220k: "2", fte_headcount: "10" },
      { legal_name: "Startup Tie Small", high_comp_employees_over_220k: "5", fte_headcount: "12" },
      { legal_name: "Startup Tie Large", high_comp_employees_over_220k: "5", fte_headcount: "49" },
      { legal_name: "Growth Boundary Co", high_comp_employees_over_220k: "5", fte_headcount: "50" },
      { legal_name: "Growth Leader Co", high_comp_employees_over_220k: "25", fte_headcount: "150" },
    ];

    for (const sub of submissions) {
      const res = await SELF.fetch(`${ORIGIN}/api/nominate`, {
        method: "POST",
        body: buildNominationForm(sub),
        headers: { "CF-Connecting-IP": nextIp() },
        redirect: "manual",
      });
      expect(res.status).toBe(303);
      expect(res.headers.get("Location")).toBe(`${ORIGIN}/leaderboard/nominate/thanks/`);
    }

    const { results } = await env.DB.prepare("SELECT payload FROM nominations ORDER BY id").all<{ payload: string }>();
    expect(results).toHaveLength(submissions.length);

    const parsed = results.map((row) => NominationSchema.parse(JSON.parse(row.payload)));
    const ranked = rankNominees(parsed, activityScore);

    expect(ranked.startup.map((e) => [e.rank, e.nominee.legal_name, e.score.highCompEmployees, e.score.tieBreak])).toEqual([
      [1, "Startup Tie Large", 5, 49],
      [2, "Startup Tie Small", 5, 12],
      [3, "Startup Lower Co", 2, 10],
    ]);
    expect(ranked.growth.map((e) => [e.rank, e.nominee.legal_name, e.score.highCompEmployees, e.score.tieBreak])).toEqual([
      [1, "Growth Leader Co", 25, 150],
      [2, "Growth Boundary Co", 5, 50],
    ]);
  });

  it("keeps GET /api/startup-ratings in parity with Bayesian Karma constants and isolated from nominations", async () => {
    server.use(turnstilePasses());
    const nominateRes = await SELF.fetch(`${ORIGIN}/api/nominate`, {
      method: "POST",
      body: buildNominationForm({
        legal_name: "Peak Robotics",
        high_comp_employees_over_220k: "19",
        fte_headcount: "42",
        contact_email: "private-founder@example.org",
      }),
      headers: { "CF-Connecting-IP": nextIp() },
      redirect: "manual",
    });
    expect(nominateRes.status).toBe(303);

    const nowIso = new Date().toISOString();
    // Fixture company IDs from site/test/fixtures/assets/data/companies.json:
    // peak-robotics gets 5 verified ratings (meets quorum N >= 5)
    // canyon-bio gets 4 verified ratings (below quorum, must stay hidden)
    for (let i = 0; i < 5; i++) await seedStartupRating("peak-robotics", i, 5, nowIso);
    for (let i = 0; i < 4; i++) await seedStartupRating("canyon-bio", i, 5, nowIso);

    const res = await SELF.fetch(`${ORIGIN}/api/startup-ratings`);
    expect(res.status).toBe(200);
    const rawText = await res.text();
    expect(rawText).not.toContain("high_comp_employees_over_220k");
    expect(rawText).not.toContain("fte_headcount");
    expect(rawText).not.toContain("private-founder@example.org");

    const body = JSON.parse(rawText) as {
      ratings_open: boolean;
      minimum_public_ratings: number;
      bayesian_m: number;
      decay_half_life_months: number;
      entries: Array<{
        target_id: string;
        ratings_count: number;
        bayesian_score: number;
        tier: { id: string; label: string };
      }>;
    };

    expect(body.ratings_open).toBe(true);
    expect(body.minimum_public_ratings).toBe(INVESTOR_RATING_MIN_PUBLIC);
    expect(body.bayesian_m).toBe(BAYESIAN_MIN_RATINGS);
    expect(body.decay_half_life_months).toBe(INVESTOR_DECAY_HALF_LIFE_MONTHS);

    expect(body.entries.map((e) => e.target_id)).toEqual(["peak-robotics"]);
    const peak = body.entries[0]!;
    const expectedBayesian = Math.round(bayesianScore(5, 5, BAYESIAN_PRIOR_MEAN, BAYESIAN_MIN_RATINGS) * 1000) / 1000;
    expect(peak.ratings_count).toBe(5);
    expect(peak.bayesian_score).toBe(expectedBayesian);
    expect(peak.tier.id).toBe(tierForTargetScore("startup", expectedBayesian).id);
    expect(peak.tier.label).toBe(tierForTargetScore("startup", expectedBayesian).label);
  });
});
