import {
  BAYESIAN_MIN_RATINGS,
  BAYESIAN_PRIOR_MEAN,
  INVESTOR_RATING_MIN_PUBLIC,
  STARTUP_CRITERIA,
  bayesianScore,
  tierForTargetScore,
  tiersFor,
} from "@cs/shared";
import { describe, expect, it } from "vitest";

import {
  type ActivityInput,
  CASH_COMP_THRESHOLD_USD,
  DENVER_COMFORTABLE_LIVING_USD,
  GROWTH_TIER_MIN_FTE,
  MIN_HIGH_COMP_EMPLOYEES,
  activityScore,
  rankNominees,
} from "../../../src/lib/leaderboard/score";

const nominee = (
  legal_name: string,
  highCompEmployees: number,
  fte = 20,
): ActivityInput => ({
  legal_name,
  reporting_year: 2026,
  high_comp_employees_over_220k: highCompEmployees,
  fte_headcount: fte,
});

describe("April 2027 cash-comp scoring constants", () => {
  it("pins 2x SmartAsset Denver comfortable living rounded to $220,000, floor >= 1, and Growth >= 50 FTE", () => {
    expect(DENVER_COMFORTABLE_LIVING_USD).toBe(108_992);
    expect(CASH_COMP_THRESHOLD_USD).toBe(220_000);
    expect(MIN_HIGH_COMP_EMPLOYEES).toBe(1);
    expect(GROWTH_TIER_MIN_FTE).toBe(50);
  });
});

describe("activityScore (April 2027 threshold boundaries)", () => {
  it("returns null below the minimum floor or for invalid headcounts", () => {
    expect(activityScore(nominee("Zero", 0, 10))).toBeNull();
    expect(activityScore(nominee("Negative", -1, 10))).toBeNull();
    expect(activityScore(nominee("Fractional", 1.5, 10))).toBeNull();
    expect(activityScore(nominee("NaN", Number.NaN, 10))).toBeNull();
    expect(activityScore(nominee("Inf", Number.POSITIVE_INFINITY, 10))).toBeNull();
    expect(activityScore(nominee("NegFte", 2, -1))).toBeNull();
    expect(activityScore(nominee("FracFte", 2, 10.5))).toBeNull();
    expect(activityScore(nominee("NaNFte", 2, Number.NaN))).toBeNull();
  });

  it("qualifies at the exact floor of 1 employee paid over $220,000", () => {
    expect(activityScore(nominee("Floor", 1, 5))).toEqual({
      tier: "startup",
      highCompEmployees: 1,
      tieBreak: 5,
    });
    expect(activityScore(nominee("ContractorOnly", 2, 0))).toEqual({
      tier: "startup",
      highCompEmployees: 2,
      tieBreak: 0,
    });
  });

  it("splits startup (< 50 FTE) and growth (>= 50 FTE) peer tiers cleanly", () => {
    expect(activityScore(nominee("ZeroFte", 1, 0))?.tier).toBe("startup");
    expect(activityScore(nominee("OneFte", 1, 1))?.tier).toBe("startup");
    expect(activityScore(nominee("EdgeStartup", 10, 49))?.tier).toBe("startup");
    expect(activityScore(nominee("EdgeGrowth", 10, 50))?.tier).toBe("growth");
    expect(activityScore(nominee("AboveGrowth", 10, 51))?.tier).toBe("growth");
    expect(activityScore(nominee("LargeGrowth", 80, 500))?.tier).toBe("growth");
  });

  it("is stage-neutral and independent of legal_name", () => {
    const a = activityScore(nominee("Bootstrapped Labs", 6, 18));
    const b = activityScore(nominee("Venture Rocket Inc.", 6, 18));
    expect(a).toEqual(b);
  });

  it("scores more qualifying employees strictly higher with finite outputs", () => {
    const higher = activityScore(nominee("High", 12, 30))!;
    const lower = activityScore(nominee("Low", 4, 30))!;
    expect(Number.isFinite(higher.highCompEmployees)).toBe(true);
    expect(Number.isFinite(higher.tieBreak)).toBe(true);
    expect(higher.highCompEmployees).toBeGreaterThan(lower.highCompEmployees);
  });
});

describe("rankNominees (contract and tie-break parity)", () => {
  it("orders by highCompEmployees high to low and numbers ranks from 1 within each tier", () => {
    const r = rankNominees([
      nominee("Slow", 2, 10),
      nominee("Fast", 14, 40),
      nominee("Mid", 7, 25),
    ]);
    expect(r.startup.map((e) => e.nominee.legal_name)).toEqual(["Fast", "Mid", "Slow"]);
    expect(r.startup.map((e) => e.rank)).toEqual([1, 2, 3]);
  });

  it("keeps startup (< 50 FTE) and growth (>= 50 FTE) tiers separate with independent rank 1", () => {
    const r = rankNominees([
      nominee("Startup Top", 12, 49),
      nominee("Growth Edge", 5, 50),
      nominee("Growth Top", 25, 150),
    ]);
    expect(r.startup.map((e) => [e.nominee.legal_name, e.rank])).toEqual([["Startup Top", 1]]);
    expect(r.growth.map((e) => [e.nominee.legal_name, e.rank])).toEqual([
      ["Growth Top", 1],
      ["Growth Edge", 2],
    ]);
  });

  it("leaves out nominees below the floor of 1 qualifying employee", () => {
    const r = rankNominees([nominee("Zero", 0, 80), nominee("One", 1, 10)]);
    expect([...r.startup, ...r.growth].map((e) => e.nominee.legal_name)).toEqual(["One"]);
  });

  it("breaks equal highCompEmployees ties by total fte_headcount, high to low", () => {
    const r = rankNominees([
      nominee("Lean Startup", 5, 15),
      nominee("Larger Startup", 5, 30),
      nominee("Mid Growth", 10, 60),
      nominee("Big Growth", 10, 120),
    ]);
    expect(r.startup.map((e) => e.nominee.legal_name)).toEqual(["Larger Startup", "Lean Startup"]);
    expect(r.growth.map((e) => e.nominee.legal_name)).toEqual(["Big Growth", "Mid Growth"]);
  });

  it("falls back to legal name A to Z when highCompEmployees and fte_headcount both tie", () => {
    const r = rankNominees([nominee("Zeta", 5, 20), nominee("Alpha", 5, 20)]);
    expect(r.startup.map((e) => [e.nominee.legal_name, e.rank])).toEqual([
      ["Alpha", 1],
      ["Zeta", 2],
    ]);
  });

  it("gives the same order regardless of arrival order and does not mutate input", () => {
    const list = [nominee("C", 3, 12), nominee("A", 3, 12), nominee("B", 9, 25)];
    const forward = rankNominees(list).startup.map((e) => e.nominee.legal_name);
    const backward = rankNominees([...list].reverse()).startup.map((e) => e.nominee.legal_name);
    expect(forward).toEqual(["B", "A", "C"]);
    expect(backward).toEqual(forward);
    expect(list.map((n) => n.legal_name)).toEqual(["C", "A", "B"]);
  });

  it("drops a score that is not a finite number instead of sorting it", () => {
    const r = rankNominees([nominee("Broken", 1, 10)], () => ({
      tier: "startup",
      highCompEmployees: Infinity,
      tieBreak: 0,
    }));
    expect(r.startup).toEqual([]);
  });
});

describe("Karma and score parity (Pillar 1 and Pillar 2 independence)", () => {
  it("keeps startup Karma weights summing to 1.0 with locked quorum and Bayesian constants", () => {
    const weightSum = STARTUP_CRITERIA.reduce((sum, c) => sum + c.weight, 0);
    expect(weightSum).toBeCloseTo(1, 9);
    expect(INVESTOR_RATING_MIN_PUBLIC).toBe(5);
    expect(BAYESIAN_MIN_RATINGS).toBe(10);
    expect(BAYESIAN_PRIOR_MEAN).toBe(3);
  });

  it("maps five contiguous startup Karma tiers from 1.00 to 5.00 independently of headcount scoring", () => {
    const tiers = tiersFor("startup");
    expect(tiers).toHaveLength(5);
    expect(tiers[0]?.label).toBe("Rocket Titan");
    expect(tiers[0]?.max).toBe(5);
    expect(tiers[4]?.min).toBe(1);
    for (let i = 0; i < tiers.length - 1; i++) {
      expect(tiers[i]!.min - tiers[i + 1]!.max).toBeCloseTo(0.01, 2);
    }

    const shrunk = bayesianScore(5, 5, BAYESIAN_PRIOR_MEAN, BAYESIAN_MIN_RATINGS);
    expect(shrunk).toBeCloseTo(3.6666667, 6);
    expect(tierForTargetScore("startup", shrunk).id).toBe(tiers[1]?.id);
  });
});
