// GET /data/contributor-leaderboard.json: active public-repo contributors
// ranked by |additions| + |deletions| across Colorado-Startups GitHub repos.
import { jsonFile } from "../../lib/data/open-data";
import { CONTRIBUTORS_SNAPSHOT } from "../../lib/leaderboard/contributors";

export function GET() {
  return jsonFile(CONTRIBUTORS_SNAPSHOT);
}
