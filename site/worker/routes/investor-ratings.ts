// GET /api/investor-ratings: live D1 investor rating tiers with 24m recency
// decay, Bayesian shrinkage (m = 10), directory allowlist, and default full-public visibility.

import { respondWithTargetRatings } from "../lib/ratings-route";
import { loadOpenData } from "../mcp/data";

export async function handle(_request: Request, env: Env): Promise<Response> {
  const data = await loadOpenData(env.ASSETS);
  const allowedIds = new Set(data.investors.map((i) => i.id));
  return respondWithTargetRatings(env, "investor", allowedIds, "Investor ratings unavailable.");
}
