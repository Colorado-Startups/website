import { describe, expect, it } from "vitest";

import {
  type ActivityInput,
  type ActivityScore,
  ActivityScoreNotWrittenError,
  activityScore,
  pastYearEconomicActivityUsd,
  rankNominees,
} from "../../../src/lib/leaderboard/score";

const nominee = (
  legal_name: string,
  revenue: number,
  funding = 0,
  costs = 0,
  fte = 10,
): ActivityInput => ({
  legal_name,
  reporting_year: 2025,
  past_year_revenue_usd: revenue,
  ...(funding > 0 ? { past_year_funding_usd: funding } : {}),
  ...(costs > 0 ? { past_year_costs_usd: costs } : {}),
  fte_headcount: fte,
});

// A stand-in scorer with fixed, simple rules, so the ranking mechanics are
// tested independently of the thresholds Paul sets in activityScore().
const fakeScorer = (n: ActivityInput): ActivityScore | null => {
  if (n.past_year_revenue_usd < 100) return null;
  const activityUsd = pastYearEconomicActivityUsd(n);
  return {
    tier: activityUsd >= 10_000 ? "growth" : "startup",
    activityUsd,
    tieBreak: n.past_year_revenue_usd,
  };
};

describe("pastYearEconomicActivityUsd", () => {
  it("sums past-year revenue, optional funding, and optional operating costs", () => {
    expect(pastYearEconomicActivityUsd(nominee("RevOnly", 1_000_000))).toBe(1_000_000);
    expect(pastYearEconomicActivityUsd(nominee("Full", 1_000_000, 2_500_000, 500_000))).toBe(4_000_000);
  });
});

describe("rankNominees (contract, independent of activityScore)", () => {
  it("orders by activityUsd, high to low, and numbers ranks from 1 within each tier", () => {
    const r = rankNominees(
      [nominee("Slow", 150), nominee("Fast", 900, 500), nominee("Mid", 300, 200)],
      fakeScorer,
    );
    expect(r.startup.map((e) => e.nominee.legal_name)).toEqual(["Fast", "Mid", "Slow"]);
    expect(r.startup.map((e) => e.rank)).toEqual([1, 2, 3]);
  });

  it("keeps tiers apart, each with its own rank 1", () => {
    const r = rankNominees([nominee("Small", 5_000), nominee("Big", 10_000, 5_000)], fakeScorer);
    expect(r.startup.map((e) => [e.nominee.legal_name, e.rank])).toEqual([["Small", 1]]);
    expect(r.growth.map((e) => [e.nominee.legal_name, e.rank])).toEqual([["Big", 1]]);
  });

  it("leaves out nominees the scorer marks ineligible", () => {
    const r = rankNominees([nominee("Tiny", 50, 5_000), nominee("Real", 2_000)], fakeScorer);
    expect([...r.startup, ...r.growth].map((e) => e.nominee.legal_name)).toEqual(["Real"]);
  });

  it("breaks an activityUsd tie with tieBreak, high to low", () => {
    // Both have 4,000 total activity; B has higher past-year revenue.
    const r = rankNominees([nominee("A", 1_000, 3_000), nominee("B", 3_000, 1_000)], fakeScorer);
    expect(r.startup.map((e) => e.nominee.legal_name)).toEqual(["B", "A"]);
  });

  it("falls back to legal name A to Z when activityUsd and tieBreak both tie", () => {
    const r = rankNominees([nominee("Zeta", 2_000), nominee("Alpha", 2_000)], fakeScorer);
    expect(r.startup.map((e) => [e.nominee.legal_name, e.rank])).toEqual([
      ["Alpha", 1],
      ["Zeta", 2],
    ]);
  });

  it("gives the same order whatever order the nominees arrive in", () => {
    const list = [nominee("C", 300), nominee("A", 300), nominee("B", 900)];
    const forward = rankNominees(list, fakeScorer).startup.map((e) => e.nominee.legal_name);
    const backward = rankNominees([...list].reverse(), fakeScorer).startup.map((e) => e.nominee.legal_name);
    expect(forward).toEqual(["B", "A", "C"]);
    expect(backward).toEqual(forward);
  });

  it("drops a score that is not a finite number instead of sorting it", () => {
    const r = rankNominees([nominee("Broken", 100)], () => ({ tier: "startup", activityUsd: Infinity, tieBreak: 0 }));
    expect(r.startup).toEqual([]);
  });

  it("does not modify the input array", () => {
    const list = [nominee("B", 200), nominee("A", 900)];
    rankNominees(list, fakeScorer);
    expect(list.map((n) => n.legal_name)).toEqual(["B", "A"]);
  });
});

// activityScore() awaits Paul's April edition thresholds. Until then it throws,
// and these invariant checks switch on once the body stops throwing.
const written = (() => {
  try {
    activityScore(nominee("Probe", 2_000_000));
    return true;
  } catch (err) {
    return !(err instanceof ActivityScoreNotWrittenError);
  }
})();

describe("activityScore placeholder", () => {
  it.skipIf(written)("throws a named error until Paul writes it", () => {
    expect(() => activityScore(nominee("X", 2))).toThrow(ActivityScoreNotWrittenError);
  });
});

describe.skipIf(!written)("activityScore (invariants any choice must keep)", () => {
  it("returns finite numbers and a known tier for an eligible company", () => {
    const s = activityScore(nominee("Solid", 2_000_000, 1_000_000, 500_000));
    expect(s).not.toBeNull();
    expect(Number.isFinite(s!.activityUsd)).toBe(true);
    expect(Number.isFinite(s!.tieBreak)).toBe(true);
    expect(["startup", "growth"]).toContain(s!.tier);
  });

  it("scores higher past-year activity higher for equal revenue", () => {
    const higher = activityScore(nominee("High", 2_000_000, 4_000_000, 1_000_000))!;
    const lower = activityScore(nominee("Low", 2_000_000, 0, 500_000))!;
    expect(higher.activityUsd).toBeGreaterThan(lower.activityUsd);
  });

  it("does not depend on the company's name", () => {
    expect(activityScore(nominee("A", 2_000_000, 500_000))).toEqual(activityScore(nominee("B", 2_000_000, 500_000)));
  });
});
