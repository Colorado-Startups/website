// GET /api/mentor-ratings: live D1 mentor World Impact Karma aggregates
// with 24m recency decay, Bayesian shrinkage (m = 10), and default full-public visibility.

import { respondWithTargetRatings } from "../lib/ratings-route";
import { loadOpenData } from "../mcp/data";

export async function handle(_request: Request, env: Env): Promise<Response> {
  const data = await loadOpenData(env.ASSETS);
  const allowedIds = new Set((data.mentors ?? []).map((m) => m.id));
  return respondWithTargetRatings(env, "mentor", allowedIds, "Mentor ratings unavailable.");
}
