// GET /api/investor-ratings: live D1 investor rating tiers with 24m recency
// decay, Bayesian shrinkage (m = 10), directory allowlist, and top-public gating.

import {
  BAYESIAN_MIN_RATINGS,
  DEFAULT_INVESTOR_VISIBILITY_MODE,
  INVESTOR_DECAY_HALF_LIFE_MONTHS,
  INVESTOR_RATING_MIN_PUBLIC,
} from "@cs/shared";

import { errText } from "../lib/errors";
import { json } from "../lib/forms";
import { computeInvestorRatingAggregates } from "../lib/investor-ratings";
import { loadOpenData } from "../mcp/data";

export async function handle(_request: Request, env: Env): Promise<Response> {
  try {
    const data = await loadOpenData(env.ASSETS);
    const allowedIds = new Set(data.investors.map((i) => i.id));
    const { entries, gatedTargetIds } = await computeInvestorRatingAggregates(
      env.DB,
      new Date(),
      DEFAULT_INVESTOR_VISIBILITY_MODE,
      allowedIds,
    );
    return json({
      visibility_mode: DEFAULT_INVESTOR_VISIBILITY_MODE,
      minimum_public_ratings: INVESTOR_RATING_MIN_PUBLIC,
      bayesian_m: BAYESIAN_MIN_RATINGS,
      decay_half_life_months: INVESTOR_DECAY_HALF_LIFE_MONTHS,
      entries,
      gated_target_ids: gatedTargetIds,
    });
  } catch (err) {
    console.error("investor-ratings: D1 read failed:", errText(err));
    return json({ error: "Investor ratings unavailable." }, 503);
  }
}
