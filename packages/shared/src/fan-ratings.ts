// Fan favorite rating contracts and pure scoring helpers. Ratings use a 1 to
// 5 scale. No word for the person submitting a rating is stored in the public
// aggregate; only the count and scores leave the private intake.

import * as z from "zod";

import { SlugSchema } from "./resource";

export const STARTUP_CRITERIA = [
  { id: "product_innovation", weight: 0.2 },
  { id: "customer_traction", weight: 0.2 },
  { id: "founder_grit", weight: 0.15 },
  { id: "colorado_impact", weight: 0.15 },
  { id: "team_culture", weight: 0.1 },
  { id: "market_ambition", weight: 0.1 },
  { id: "momentum", weight: 0.1 },
] as const;

export const INVESTOR_CRITERIA = [
  { id: "founder_friendliness", weight: 0.2 },
  { id: "process_speed", weight: 0.15 },
  { id: "post_invest_support", weight: 0.15 },
  { id: "colorado_commitment", weight: 0.15 },
  { id: "domain_insight", weight: 0.15 },
  { id: "follow_on_network", weight: 0.1 },
  { id: "communication_trust", weight: 0.1 },
] as const;

export const ANGEL_INVESTOR_CRITERIA = [
  { id: "founder_friendliness", label: "Founder Friendliness & Fair Terms", weight: 0.2 },
  { id: "decision_speed", label: "Speed & Clarity of Decisions", weight: 0.15 },
  { id: "hands_on_help", label: "Hands-On Help & Warm Intros", weight: 0.15 },
  { id: "world_impact", label: "World Impact, Goodwill & Ecosystem Benefit", weight: 0.15 },
  { id: "domain_operator_insight", label: "Domain & Operator Insight", weight: 0.15 },
  { id: "follow_on_network", label: "Co-Investor & Follow-On Network", weight: 0.1 },
  { id: "communication_trust", label: "Communication, Candor & Trust", weight: 0.1 },
] as const;

export const SPONSOR_CRITERIA = [
  { id: "founder_value", label: "Direct Founder Value & Perks", weight: 0.2 },
  { id: "program_backing", label: "Year-Round Event & Program Backing", weight: 0.2 },
  { id: "low_pitch_respect", label: "Zero-Spam & Low-Pitch Respect", weight: 0.15 },
  { id: "grassroots_commitment", label: "World Impact, Goodwill & Grassroots Benefit", weight: 0.15 },
  { id: "mentor_access", label: "Access to Mentors & Resources", weight: 0.1 },
  { id: "regional_reach", label: "Inclusivity Across Colorado Regions", weight: 0.1 },
  { id: "reliability", label: "Follow-Through & Reliability", weight: 0.1 },
] as const;

export const MENTOR_CRITERIA = [
  { id: "world_impact", label: "World Impact, Goodwill & Community Benefit", weight: 0.2 },
  { id: "goodwill_generosity", label: "Generosity & No-Strings Help", weight: 0.2 },
  { id: "founder_benefit", label: "Clear Founder Benefit & Outcomes", weight: 0.15 },
  { id: "actionable_guidance", label: "Practical, Specific Guidance", weight: 0.15 },
  { id: "colorado_commitment", label: "Colorado Ecosystem Commitment", weight: 0.1 },
  { id: "responsiveness", label: "Responsiveness & Follow-Through", weight: 0.1 },
  { id: "inclusivity_trust", label: "Trust, Candor & Inclusivity", weight: 0.1 },
] as const;

export const ECON_DEV_CRITERIA = [
  { id: "founder_access", label: "Equitable Access & No-Cost Guidance", weight: 0.2 },
  { id: "capital_navigation", label: "Grant, Loan & Capital Navigation", weight: 0.2 },
  { id: "practical_outcomes", label: "Measurable Business & Job Outcomes", weight: 0.15 },
  { id: "world_impact", label: "World Impact, Goodwill & Regional Vitality", weight: 0.15 },
  { id: "responsiveness", label: "Responsiveness & Follow-Through", weight: 0.1 },
  { id: "rural_reach", label: "Regional & Rural Community Reach", weight: 0.1 },
  { id: "transparency_trust", label: "Transparency, Candor & Trust", weight: 0.1 },
] as const;

export const CONTRIBUTOR_CRITERIA = [
  { id: "world_impact", label: "World Impact, Goodwill & Community Benefit", weight: 0.2 },
  { id: "code_craft", label: "Code Craft, Simplification & Tech-Debt Removal", weight: 0.2 },
  { id: "constructive_reviews", label: "Constructive PR Reviews & Unblocking Others", weight: 0.15 },
  { id: "docs_clarity", label: "Clear Documentation, Tests & Visual Explanations", weight: 0.15 },
  { id: "colorado_ecosystem", label: "Colorado Ecosystem Commitment", weight: 0.1 },
  { id: "responsiveness", label: "Responsiveness & Follow-Through", weight: 0.1 },
  { id: "inclusivity_trust", label: "Welcoming Mentorship, Trust & Candor", weight: 0.1 },
] as const;

export const BAYESIAN_MIN_RATINGS = 10;
export const INVESTOR_RATING_MIN_PUBLIC = 5;
export const INVESTOR_DECAY_HALF_LIFE_MONTHS = 24;
export const FAN_RATING_MIN = 1;
export const FAN_RATING_MAX = 5;
export const BAYESIAN_PRIOR_MEAN = (FAN_RATING_MIN + FAN_RATING_MAX) / 2;

export const INVESTOR_VISIBILITY_MODES = ["top-public", "full-public"] as const;
export type InvestorVisibilityMode = (typeof INVESTOR_VISIBILITY_MODES)[number];
export const DEFAULT_INVESTOR_VISIBILITY_MODE: InvestorVisibilityMode = "top-public";

export interface InvestorRatingTier {
  readonly id: "peak-backer" | "basecamp-ally" | "trail-partner" | "rocky-path" | "greedy-goblin";
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly tone: "positive" | "neutral" | "caution";
  readonly publicDefault: boolean;
  readonly summary: string;
}

export const INVESTOR_RATING_TIERS: readonly InvestorRatingTier[] = [
  {
    id: "peak-backer",
    label: "Peak Backer",
    min: 4.3,
    max: 5.0,
    tone: "positive",
    publicDefault: true,
    summary: "Standout founder-friendly terms, responsiveness, and follow-through.",
  },
  {
    id: "basecamp-ally",
    label: "Basecamp Ally",
    min: 3.6,
    max: 4.29,
    tone: "positive",
    publicDefault: true,
    summary: "Supportive partner with reliable communication and Colorado engagement.",
  },
  {
    id: "trail-partner",
    label: "Trail Partner",
    min: 2.8,
    max: 3.59,
    tone: "neutral",
    publicDefault: true,
    summary: "Solid standard investor experience with mixed speed or support.",
  },
  {
    id: "rocky-path",
    label: "Rocky Path",
    min: 2.0,
    max: 2.79,
    tone: "caution",
    publicDefault: false,
    summary: "Reported friction in responsiveness, terms, or founder alignment.",
  },
  {
    id: "greedy-goblin",
    label: "Greedy Goblin",
    min: 1.0,
    max: 1.99,
    tone: "caution",
    publicDefault: false,
    summary: "Persistent founder-reported red flags; gated to verified founders on guild.coloradostartups.org.",
  },
] as const;

/** Maps a verified score on the 1 to 5 scale to its Founder Rating Tier. */
export function investorTierForScore(score: number): InvestorRatingTier {
  if (!Number.isFinite(score) || score < FAN_RATING_MIN || score > FAN_RATING_MAX) {
    throw new Error(`score must be between ${FAN_RATING_MIN} and ${FAN_RATING_MAX}`);
  }
  if (score >= 4.3) return INVESTOR_RATING_TIERS[0]!;
  if (score >= 3.6) return INVESTOR_RATING_TIERS[1]!;
  if (score >= 2.8) return INVESTOR_RATING_TIERS[2]!;
  if (score >= 2.0) return INVESTOR_RATING_TIERS[3]!;
  return INVESTOR_RATING_TIERS[4]!;
}

/** Exponential recency weight with a 24-month default half-life. */
export function recencyDecayWeight(monthsAgo: number, halfLifeMonths = INVESTOR_DECAY_HALF_LIFE_MONTHS): number {
  if (!Number.isFinite(monthsAgo) || monthsAgo < 0) throw new Error("monthsAgo must be nonnegative");
  if (!Number.isFinite(halfLifeMonths) || halfLifeMonths <= 0) throw new Error("halfLifeMonths must be positive");
  return Math.pow(0.5, monthsAgo / halfLifeMonths);
}

/** Computes a recency-decayed weighted mean across verified ratings, or null when empty. */
export function decayedWeightedMean(
  entries: readonly { score: number; monthsAgo: number }[],
  halfLifeMonths = INVESTOR_DECAY_HALF_LIFE_MONTHS,
): number | null {
  if (entries.length === 0) return null;
  let weightedSum = 0;
  let totalWeight = 0;
  for (const entry of entries) {
    if (!Number.isFinite(entry.score) || entry.score < FAN_RATING_MIN || entry.score > FAN_RATING_MAX) {
      throw new Error(`score must be between ${FAN_RATING_MIN} and ${FAN_RATING_MAX}`);
    }
    const weight = recencyDecayWeight(entry.monthsAgo, halfLifeMonths);
    weightedSum += entry.score * weight;
    totalWeight += weight;
  }
  return totalWeight > 0 ? Math.max(FAN_RATING_MIN, Math.min(FAN_RATING_MAX, weightedSum / totalWeight)) : null;
}

/** Returns true when a firm meets the minimum public count and visibility policy for its tier. */
export function isInvestorTierVisible(
  tier: InvestorRatingTier,
  ratingsCount: number,
  mode: InvestorVisibilityMode = DEFAULT_INVESTOR_VISIBILITY_MODE,
): boolean {
  if (!Number.isInteger(ratingsCount) || ratingsCount < INVESTOR_RATING_MIN_PUBLIC) return false;
  return mode === "full-public" || tier.publicDefault;
}

type Criterion = { readonly id: string; readonly weight: number };
export const FAN_RATING_TARGET_TYPES = [
  "startup",
  "investor",
  "angel-investor",
  "sponsor",
  "mentor",
  "economic-development",
  "contributor",
] as const;
export type FanRatingTargetType = (typeof FAN_RATING_TARGET_TYPES)[number];

/** The weighted mean for one complete set of criterion ratings. Throws when a criterion is missing. */
export function weightedScore(criteria: readonly Criterion[], ratings: Readonly<Record<string, number>>): number {
  return criteria.reduce((sum, criterion) => {
    const rating = ratings[criterion.id];
    if (typeof rating !== "number" || !Number.isFinite(rating)) throw new Error(`missing rating: ${criterion.id}`);
    return sum + rating * criterion.weight;
  }, 0);
}

/** A Bayesian average pulled toward the board mean until a target has enough ratings. */
export function bayesianScore(rawAvg: number, count: number, boardMean: number, m = BAYESIAN_MIN_RATINGS): number {
  if (!Number.isFinite(rawAvg) || !Number.isFinite(boardMean)) throw new Error("scores must be finite");
  if (!Number.isInteger(count) || count < 0) throw new Error("count must be a nonnegative integer");
  if (!Number.isFinite(m) || m <= 0) throw new Error("m must be positive");
  return (count * rawAvg + m * boardMean) / (count + m);
}

const RatingValueSchema = z.number().min(FAN_RATING_MIN).max(FAN_RATING_MAX);
const RatingsSchema = z.record(z.string(), RatingValueSchema);
export function criteriaFor(targetType: FanRatingTargetType): readonly Criterion[] {
  if (targetType === "startup") return STARTUP_CRITERIA;
  if (targetType === "investor") return INVESTOR_CRITERIA;
  if (targetType === "angel-investor") return ANGEL_INVESTOR_CRITERIA;
  if (targetType === "mentor") return MENTOR_CRITERIA;
  if (targetType === "economic-development") return ECON_DEV_CRITERIA;
  if (targetType === "contributor") return CONTRIBUTOR_CRITERIA;
  return SPONSOR_CRITERIA;
}

const fanTarget = {
  target_type: z.enum(FAN_RATING_TARGET_TYPES),
  target_id: SlugSchema,
};

// One rating submission. It must rate every criterion for its target type and
// no other criterion, so a bad client cannot shift the weights.
export const FanRatingSubmissionSchema = z
  .object({
    ...fanTarget,
    ratings: RatingsSchema,
    comment: z.string().max(500).optional(),
  })
  .superRefine((submission, ctx) => {
    const want = criteriaFor(submission.target_type).map((c) => c.id);
    const got = Object.keys(submission.ratings);
    const exact = got.length === want.length && want.every((id) => Object.hasOwn(submission.ratings, id));
    if (!exact) ctx.addIssue({ code: "custom", path: ["ratings"], message: `needs exactly ${want.join(", ")}` });
  });
export type FanRatingSubmission = z.infer<typeof FanRatingSubmissionSchema>;

// The public aggregate for one startup or investor. `weighted_score` is the
// raw weighted mean; `bayesian_score` is the ranking score after shrinkage.
export const FanFavoriteAggregateSchema = z.object({
  ...fanTarget,
  ratings_count: z.number().int().nonnegative(),
  weighted_score: z.number().min(0).max(FAN_RATING_MAX),
  bayesian_score: z.number().min(0).max(FAN_RATING_MAX),
  criteria_averages: z.record(z.string(), z.number().min(0).max(FAN_RATING_MAX)),
  updated_at: z.iso.datetime({ offset: true }),
});
export type FanFavoriteAggregate = z.infer<typeof FanFavoriteAggregateSchema>;
