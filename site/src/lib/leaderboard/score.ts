// Scoring for verified Leaderboard editions. Honoree editions are unranked and
// never call this file.
//
// Split on purpose:
//   - activityScore() holds every judgment call for single reporting-year
//     (past-year) economic activity editions: minimum floor, peer tier
//     boundary, and tie-break. Paul writes its body before an April edition locks.
//   - rankNominees() is mechanics: drop the ineligible, split by tier, sort,
//     number. It is written and tested now against an injected scorer, so it
//     does not wait on activityScore().

import type { Nomination } from "@cs/shared";

type Tier = "startup" | "growth";

/** The slice of a nomination that scoring may read. Nothing else is in scope. */
export type ActivityInput = Pick<
  Nomination,
  | "legal_name"
  | "reporting_year"
  | "past_year_revenue_usd"
  | "past_year_funding_usd"
  | "past_year_costs_usd"
  | "fte_headcount"
>;

export interface ActivityScore {
  /** Which list the company competes on. */
  tier: Tier;
  /** Past-year economic activity score in USD. Higher ranks first. Published as a range only. */
  activityUsd: number;
  /** Breaks a tie in activityUsd. Higher ranks first. Never shown publicly. */
  tieBreak: number;
}

/** Past-year economic activity: Revenue + optional Fundraised Amount + optional Operating Costs. */
export function pastYearEconomicActivityUsd(n: ActivityInput): number {
  return n.past_year_revenue_usd + (n.past_year_funding_usd ?? 0) + (n.past_year_costs_usd ?? 0);
}

export class ActivityScoreNotWrittenError extends Error {
  constructor() {
    super("activityScore() is waiting for Paul's verified April edition thresholds");
    this.name = "ActivityScoreNotWrittenError";
  }
}

/**
 * Score one verified past-year nomination, or return null when it is not eligible.
 *
 * The decisions this body makes, and their trade-offs:
 *
 * 1. Activity measure. pastYearEconomicActivityUsd() sums past-year revenue,
 *    optional fundraised amount, and optional operating costs for the single
 *    reporting year. Confirm whether all three terms carry equal weight.
 *
 * 2. Minimum floor. A floor on past_year_revenue_usd or total activityUsd keeps
 *    the verified edition focused on operating companies. Return null below the
 *    floor or when revenue is zero if revenue is required.
 *
 * 3. Tiers. "startup" and "growth" let a young company compete with its peers
 *    instead of a company ten times its size. The boundary can be an activity
 *    line (USD) or an fte_headcount line.
 *
 * 4. Tie-break. Two equal activityUsd values need a second key, such as
 *    past_year_revenue_usd or fte_headcount. rankNominees() falls back to
 *    legal_name A to Z only after this.
 */
export function activityScore(_n: ActivityInput): ActivityScore | null {
  throw new ActivityScoreNotWrittenError();
}

interface RankedNominee<T extends ActivityInput> {
  nominee: T;
  score: ActivityScore;
  /** 1-based position within the tier. */
  rank: number;
}

export type Ranking<T extends ActivityInput> = Record<Tier, RankedNominee<T>[]>;

/**
 * Rank nominees within each tier: activityUsd high to low, then tieBreak high
 * to low, then legal_name A to Z so the order is total and repeatable. Companies
 * the scorer marks ineligible (null) are left out. Equal scores still get
 * distinct ranks; the name order is an ordering, not a shared place.
 */
export function rankNominees<T extends ActivityInput>(
  nominees: readonly T[],
  scorer: (n: ActivityInput) => ActivityScore | null = activityScore,
): Ranking<T> {
  const ranking: Ranking<T> = { startup: [], growth: [] };
  for (const nominee of nominees) {
    const score = scorer(nominee);
    if (score && Number.isFinite(score.activityUsd) && Number.isFinite(score.tieBreak)) {
      ranking[score.tier].push({ nominee, score, rank: 0 });
    }
  }
  for (const tier of Object.keys(ranking) as Tier[]) {
    ranking[tier].sort(
      (a, b) =>
        b.score.activityUsd - a.score.activityUsd ||
        b.score.tieBreak - a.score.tieBreak ||
        a.nominee.legal_name.localeCompare(b.nominee.legal_name, "en"),
    );
    ranking[tier].forEach((entry, i) => (entry.rank = i + 1));
  }
  return ranking;
}
