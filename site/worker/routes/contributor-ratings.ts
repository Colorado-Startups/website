// GET /api/contributor-ratings: live D1 contributor World Impact Karma aggregates
// with 24m recency decay, Bayesian shrinkage (m = 10), and snapshot allowlist filtering.

import {
  BAYESIAN_MIN_RATINGS,
  CONTRIBUTOR_LEADERBOARD_JSON_PATH,
  ContributorLeaderboardSnapshotSchema,
  INVESTOR_DECAY_HALF_LIFE_MONTHS,
} from "@cs/shared";

import { errText } from "../lib/errors";
import { json } from "../lib/forms";
import { computeTargetRatingAggregates } from "../lib/investor-ratings";

export async function handle(request: Request, env: Env): Promise<Response> {
  try {
    const assetUrl = new URL(CONTRIBUTOR_LEADERBOARD_JSON_PATH, request.url);
    const assetRes = await env.ASSETS.fetch(new Request(assetUrl));
    if (!assetRes.ok) {
      return json({ bayesian_m: BAYESIAN_MIN_RATINGS, decay_half_life_months: INVESTOR_DECAY_HALF_LIFE_MONTHS, entries: [] });
    }
    const snapshot = ContributorLeaderboardSnapshotSchema.parse(await assetRes.json());
    const allowedIds = new Set(snapshot.contributors.map((c) => c.id));
    const { entries } = await computeTargetRatingAggregates(
      env.DB,
      "contributor",
      new Date(),
      "full-public",
      allowedIds,
    );
    return json({
      bayesian_m: BAYESIAN_MIN_RATINGS,
      decay_half_life_months: INVESTOR_DECAY_HALF_LIFE_MONTHS,
      entries: entries.filter((entry) => entry.ratings_count >= BAYESIAN_MIN_RATINGS),
    });
  } catch (err) {
    console.error("contributor-ratings: D1 read failed:", errText(err));
    return json({ error: "Contributor ratings unavailable." }, 503);
  }
}
