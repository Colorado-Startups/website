// Shared GET /api/*-ratings response builder for all World Impact Karma boards.

import {
  BAYESIAN_MIN_RATINGS,
  DEFAULT_INVESTOR_VISIBILITY_MODE,
  type FanRatingTargetType,
  INVESTOR_DECAY_HALF_LIFE_MONTHS,
  INVESTOR_RATING_MIN_PUBLIC,
} from "@cs/shared";

import { errText } from "./errors";
import { json } from "./forms";
import { computeTargetRatingAggregates } from "./investor-ratings";

export async function respondWithTargetRatings(
  env: Env,
  targetType: FanRatingTargetType,
  allowedIds: ReadonlySet<string>,
  errorMessage: string,
): Promise<Response> {
  try {
    const { entries, gatedTargetIds } = await computeTargetRatingAggregates(
      env.DB,
      targetType,
      new Date(),
      DEFAULT_INVESTOR_VISIBILITY_MODE,
      allowedIds,
    );
    return json({
      ratings_open: true,
      visibility_mode: DEFAULT_INVESTOR_VISIBILITY_MODE,
      minimum_public_ratings: INVESTOR_RATING_MIN_PUBLIC,
      bayesian_m: BAYESIAN_MIN_RATINGS,
      decay_half_life_months: INVESTOR_DECAY_HALF_LIFE_MONTHS,
      entries,
      gated_target_ids: gatedTargetIds,
    });
  } catch (err) {
    console.error(`${targetType}-ratings: D1 read failed:`, errText(err));
    return json({ error: errorMessage }, 503);
  }
}
