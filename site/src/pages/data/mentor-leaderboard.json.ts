// GET /data/mentor-leaderboard.json: the community mentor directory, one
// record per mentor program, sorted by id, each with its edition groups and region.
import { getCollection } from "astro:content";

import { jsonFile, openMentors } from "../../lib/data/open-data";

export async function GET() {
  const mentors = (await getCollection("mentorLeaderboard")).map((e) => e.data);
  const editions = (await getCollection("mentorEditions")).map((e) => e.data);
  return jsonFile(openMentors(mentors, editions));
}
