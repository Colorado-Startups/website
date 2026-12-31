// Scoring for verified Leaderboard editions. Honoree editions are unranked and
// never call this file.
//
// Split on purpose:
//   - activityScore() implements the April 2027 verified Startup Leaderboard
//     rules confirmed by Paul (2026-12-30): employees paid strictly over
//     $220,000/yr in pre-tax cash compensation (salary, cash bonuses, and cash
//     proceeds from stock sold during the reporting year; unsold or paper
//     equity does not count), benchmarked at 2x SmartAsset's $108,992 Denver
//     single-adult comfortable-living salary, rounded.
//   - rankNominees() is mechanics: drop the ineligible, split by tier, sort,
//     and number 1..N within each tier.

import {
  CASH_COMP_THRESHOLD_USD,
  DENVER_COMFORTABLE_LIVING_USD,
  GROWTH_TIER_MIN_FTE,
  MIN_HIGH_COMP_EMPLOYEES,
  type Nomination,
} from "@cs/shared";

export {
  CASH_COMP_THRESHOLD_USD,
  DENVER_COMFORTABLE_LIVING_USD,
  GROWTH_TIER_MIN_FTE,
  MIN_HIGH_COMP_EMPLOYEES,
};

type Tier = "startup" | "growth";

/** The slice of a nomination that scoring may read. Nothing else is in scope. */
export type ActivityInput = Pick<
  Nomination,
  "legal_name" | "reporting_year" | "high_comp_employees_over_220k" | "fte_headcount"
>;

export interface ActivityScore {
  /** Peer tier: "startup" (< 50 FTE) or "growth" (>= 50 FTE). */
  tier: Tier;
  /** Employees paid strictly over $220,000/yr in pre-tax cash (salary, bonuses, cash-sold stock). Higher ranks first. */
  highCompEmployees: number;
  /** Breaks a tie in highCompEmployees (total fte_headcount). Higher ranks first. Never shown publicly. */
  tieBreak: number;
}

/**
 * Score one verified past-year nomination, or return null when it is not eligible.
 *
 * Confirmed April 2027 rules (stage-neutral: pre-revenue funded and bootstrapped
 * companies compete on the same count):
 * 1. Metric: count of employees paid strictly over $220,000/yr in pre-tax cash
 *    (salary, cash bonuses, and cash proceeds from company stock sold during the
 *    reporting year; paper or unsold equity does not count).
 * 2. Floor: at least MIN_HIGH_COMP_EMPLOYEES (1) qualifying employee. Non-integer,
 *    non-finite, or negative values return null.
 * 3. Tiers: fte_headcount >= GROWTH_TIER_MIN_FTE (50) -> "growth", else "startup".
 * 4. Tie-break: total fte_headcount high to low, then legal_name A to Z.
 */
export function activityScore(n: ActivityInput): ActivityScore | null {
  const count = n.high_comp_employees_over_220k;
  const fte = n.fte_headcount;
  if (!Number.isSafeInteger(count) || count < MIN_HIGH_COMP_EMPLOYEES) return null;
  if (!Number.isSafeInteger(fte) || fte < 0) return null;
  return {
    tier: fte >= GROWTH_TIER_MIN_FTE ? "growth" : "startup",
    highCompEmployees: count,
    tieBreak: fte,
  };
}

interface RankedNominee<T extends ActivityInput> {
  nominee: T;
  score: ActivityScore;
  /** 1-based position within the tier. */
  rank: number;
}

export type Ranking<T extends ActivityInput> = Record<Tier, RankedNominee<T>[]>;

/**
 * Rank nominees within each tier: highCompEmployees high to low, then tieBreak
 * high to low, then legal_name A to Z so the order is total and repeatable.
 * Companies the scorer marks ineligible (null) are left out. Equal scores still
 * get distinct ranks; the name order is an ordering, not a shared place.
 */
export function rankNominees<T extends ActivityInput>(
  nominees: readonly T[],
  scorer: (n: ActivityInput) => ActivityScore | null = activityScore,
): Ranking<T> {
  const ranking: Ranking<T> = { startup: [], growth: [] };
  for (const nominee of nominees) {
    const score = scorer(nominee);
    if (score && Number.isFinite(score.highCompEmployees) && Number.isFinite(score.tieBreak)) {
      ranking[score.tier].push({ nominee, score, rank: 0 });
    }
  }
  for (const tier of Object.keys(ranking) as Tier[]) {
    ranking[tier].sort(
      (a, b) =>
        b.score.highCompEmployees - a.score.highCompEmployees ||
        b.score.tieBreak - a.score.tieBreak ||
        a.nominee.legal_name.localeCompare(b.nominee.legal_name, "en"),
    );
    ranking[tier].forEach((entry, i) => (entry.rank = i + 1));
  }
  return ranking;
}
