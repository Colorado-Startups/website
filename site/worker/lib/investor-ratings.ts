// Computes public investor Fan Favorite aggregates from verified D1 rows
// using 24-month exponential recency decay, Bayesian shrinkage (m = 10), and
// the reversible top-public visibility policy (N >= 5; caution tiers gated).

import {
  BAYESIAN_MIN_RATINGS,
  DEFAULT_INVESTOR_VISIBILITY_MODE,
  FAN_RATING_MAX,
  FAN_RATING_MIN,
  FanFavoriteAggregateSchema,
  INVESTOR_CRITERIA,
  INVESTOR_DECAY_HALF_LIFE_MONTHS,
  INVESTOR_RATING_MIN_PUBLIC,
  type FanFavoriteAggregate,
  type InvestorRatingTier,
  type InvestorVisibilityMode,
  bayesianScore,
  decayedWeightedMean,
  investorTierForScore,
  isInvestorTierVisible,
} from "@cs/shared";

const MS_PER_MONTH = (365.25 * 86_400_000) / 12;
const NEUTRAL_MIDPOINT = (FAN_RATING_MIN + FAN_RATING_MAX) / 2;

interface RatingRow {
  target_id: string;
  updated_at: string;
  scores_json: string;
  weighted_score: number;
}

export interface PublicInvestorAggregate extends FanFavoriteAggregate {
  tier: Pick<InvestorRatingTier, "id" | "label">;
}

export interface InvestorRatingSummary {
  entries: PublicInvestorAggregate[];
  gatedTargetIds: string[];
}

function clampRating(score: number): number {
  return Math.max(FAN_RATING_MIN, Math.min(FAN_RATING_MAX, score));
}

function roundRating(score: number): number {
  return clampRating(Math.round(score * 1000) / 1000);
}

function normalizeIsoTimestamp(raw: string): { ms: number; iso: string } {
  const trimmed = raw.trim();
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(trimmed)
    ? `${trimmed.replace(" ", "T")}Z`
    : trimmed;
  const ms = Date.parse(normalized);
  if (Number.isFinite(ms)) {
    return { ms, iso: new Date(ms).toISOString() };
  }
  return { ms: Number.NaN, iso: new Date(0).toISOString() };
}

function parseCriterionScores(scoresJson: string): Record<string, number> {
  try {
    const parsed = JSON.parse(scoresJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const criterion of INVESTOR_CRITERIA) {
      const value = (parsed as Record<string, unknown>)[criterion.id];
      if (typeof value === "number" && Number.isFinite(value) && value >= FAN_RATING_MIN && value <= FAN_RATING_MAX) {
        out[criterion.id] = value;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** Filters static fan-favorite rows so premature or caution-tier investors are never leaked publicly. */
export function filterPublicFanFavorites(
  favorites: readonly FanFavoriteAggregate[],
  mode: InvestorVisibilityMode = DEFAULT_INVESTOR_VISIBILITY_MODE,
): FanFavoriteAggregate[] {
  return favorites.filter((f) => {
    if (f.target_type === "startup") {
      return f.ratings_count >= BAYESIAN_MIN_RATINGS;
    }
    if (f.ratings_count < INVESTOR_RATING_MIN_PUBLIC || f.bayesian_score < FAN_RATING_MIN || f.bayesian_score > FAN_RATING_MAX) {
      return false;
    }
    return isInvestorTierVisible(investorTierForScore(f.bayesian_score), f.ratings_count, mode);
  });
}

/**
 * Aggregates verified investor ratings from D1 with 24m decay, Bayesian shrinkage,
 * directory allowlist filtering, and visibility gating. Below-quorum and caution-tier
 * rows never enter `boardMean` so hidden votes cannot perturb published scores.
 */
export async function computeInvestorRatingAggregates(
  db: D1Database,
  now: Date = new Date(),
  mode: InvestorVisibilityMode = DEFAULT_INVESTOR_VISIBILITY_MODE,
  allowedTargetIds?: ReadonlySet<string>,
): Promise<InvestorRatingSummary> {
  const { results } = await db
    .prepare(
      "SELECT target_id, updated_at, scores_json, weighted_score FROM fan_ratings WHERE target_type = 'investor'",
    )
    .all<RatingRow>();

  if (!results || results.length === 0) {
    return { entries: [], gatedTargetIds: [] };
  }

  interface ParsedEntry {
    score: number;
    monthsAgo: number;
    updatedMs: number;
    updatedIso: string;
    criteria: Record<string, number>;
  }

  const byTarget = new Map<string, ParsedEntry[]>();

  for (const row of results) {
    if (allowedTargetIds && !allowedTargetIds.has(row.target_id)) {
      continue;
    }
    if (
      typeof row.weighted_score !== "number" ||
      !Number.isFinite(row.weighted_score) ||
      row.weighted_score < FAN_RATING_MIN ||
      row.weighted_score > FAN_RATING_MAX
    ) {
      continue;
    }
    const { ms, iso } = normalizeIsoTimestamp(row.updated_at);
    const monthsAgo = Number.isFinite(ms) ? Math.max(0, (now.getTime() - ms) / MS_PER_MONTH) : 0;
    const entry: ParsedEntry = {
      score: row.weighted_score,
      monthsAgo,
      updatedMs: Number.isFinite(ms) ? ms : 0,
      updatedIso: iso,
      criteria: parseCriterionScores(row.scores_json),
    };
    const list = byTarget.get(row.target_id);
    if (list) list.push(entry);
    else byTarget.set(row.target_id, [entry]);
  }

  const eligibleFirms: { targetId: string; entries: ParsedEntry[]; weighted: number }[] = [];
  const gatedTargetIds: string[] = [];

  for (const [targetId, targetEntries] of [...byTarget.entries()].sort(([a], [b]) => a.localeCompare(b, "en"))) {
    const count = targetEntries.length;
    if (count < INVESTOR_RATING_MIN_PUBLIC) continue;

    const rawWeighted = decayedWeightedMean(targetEntries, INVESTOR_DECAY_HALF_LIFE_MONTHS);
    if (rawWeighted === null) continue;
    const weighted = clampRating(rawWeighted);

    const prelimRounded = roundRating(bayesianScore(weighted, count, NEUTRAL_MIDPOINT, BAYESIAN_MIN_RATINGS));
    const prelimTier = investorTierForScore(prelimRounded);
    if (!isInvestorTierVisible(prelimTier, count, mode)) {
      gatedTargetIds.push(targetId);
      continue;
    }

    eligibleFirms.push({ targetId, entries: targetEntries, weighted });
  }

  if (eligibleFirms.length === 0) {
    return { entries: [], gatedTargetIds };
  }

  const publicRows = eligibleFirms.flatMap((f) => f.entries.map((e) => ({ score: e.score, monthsAgo: e.monthsAgo })));
  const rawBoardMean = decayedWeightedMean(publicRows, INVESTOR_DECAY_HALF_LIFE_MONTHS);
  const boardMean = rawBoardMean === null ? NEUTRAL_MIDPOINT : clampRating(rawBoardMean);

  const entries: PublicInvestorAggregate[] = [];

  for (const firm of eligibleFirms) {
    const count = firm.entries.length;
    const roundedBayesian = roundRating(bayesianScore(firm.weighted, count, boardMean, BAYESIAN_MIN_RATINGS));
    const tier = investorTierForScore(roundedBayesian);
    if (!isInvestorTierVisible(tier, count, mode)) {
      gatedTargetIds.push(firm.targetId);
      continue;
    }

    const criteriaAverages: Record<string, number> = {};
    for (const criterion of INVESTOR_CRITERIA) {
      const criterionEntries = firm.entries
        .filter((e) => Object.hasOwn(e.criteria, criterion.id))
        .map((e) => ({ score: e.criteria[criterion.id]!, monthsAgo: e.monthsAgo }));
      const avg = decayedWeightedMean(criterionEntries, INVESTOR_DECAY_HALF_LIFE_MONTHS);
      if (avg !== null) criteriaAverages[criterion.id] = roundRating(avg);
    }

    const latest = firm.entries.reduce((best, cur) => (cur.updatedMs > best.updatedMs ? cur : best), firm.entries[0]!);
    const aggregate = FanFavoriteAggregateSchema.parse({
      target_type: "investor",
      target_id: firm.targetId,
      ratings_count: count,
      weighted_score: roundRating(firm.weighted),
      bayesian_score: roundedBayesian,
      criteria_averages: criteriaAverages,
      updated_at: latest.updatedIso,
    });
    entries.push({ ...aggregate, tier: { id: tier.id, label: tier.label } });
  }

  gatedTargetIds.sort((a, b) => a.localeCompare(b, "en"));
  entries.sort((a, b) => b.bayesian_score - a.bayesian_score || a.target_id.localeCompare(b.target_id, "en"));
  return { entries, gatedTargetIds };
}
