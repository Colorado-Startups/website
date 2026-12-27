// GET /api/sponsor-ratings: live D1 sponsor World Impact Karma aggregates
// with 24m recency decay, Bayesian shrinkage (m = 10), and default full-public visibility.

import { respondWithTargetRatings } from "../lib/ratings-route";
import { loadOpenData } from "../mcp/data";

export async function handle(_request: Request, env: Env): Promise<Response> {
  const data = await loadOpenData(env.ASSETS);
  const allowedIds = new Set(data.sponsors.map((s) => s.id));
  return respondWithTargetRatings(env, "sponsor", allowedIds, "Sponsor ratings unavailable.");
}
