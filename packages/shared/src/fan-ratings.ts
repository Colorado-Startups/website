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

export const BAYESIAN_MIN_RATINGS = 10;
export const FAN_RATING_MIN = 1;
export const FAN_RATING_MAX = 5;

type Criterion = { readonly id: string; readonly weight: number };
export type FanRatingTargetType = "startup" | "investor";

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
const criteriaFor = (targetType: FanRatingTargetType): readonly Criterion[] =>
  targetType === "startup" ? STARTUP_CRITERIA : INVESTOR_CRITERIA;

const fanTarget = {
  target_type: z.enum(["startup", "investor"]),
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
