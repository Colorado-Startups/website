// POST /api/mentor-nominate: private mentor hour submissions into D1.
// Hour logs and contacts stay in D1; unclaimed rows purge after 180 days.

import {
  MENTOR_NOMINATE_PATH,
  MENTOR_NOMINATE_RETURN_PATHS,
  MENTOR_NOMINATE_THANKS_PATH,
  parseMentorNominationForm,
} from "../../src/lib/leaderboard/mentor-nomination";
import { createPrivateNominationHandler, runPrivateSweep } from "../lib/private-nomination";

export const MENTOR_NOMINATION_RETENTION_DAYS = 180;

export const MENTOR_NOMINATION_SWEEP_SQL =
  "UPDATE mentor_nominations SET payload = json_remove(payload,'$.past_year_mentored_hours','$.founders_mentored_count','$.contact_name','$.contact_email'), " +
  "financials_deleted_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') " +
  "WHERE edition_id IS NULL AND financials_deleted_at IS NULL " +
  `AND created_at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-${MENTOR_NOMINATION_RETENTION_DAYS} days')`;

/** Clears private mentor hour figures and contacts from unclaimed rows. */
export async function sweepMentorNominations(db: D1Database): Promise<number> {
  return runPrivateSweep(db, MENTOR_NOMINATION_SWEEP_SQL);
}

export const handle = createPrivateNominationHandler({
  logLabel: "mentor-nominate",
  routePath: "/api/mentor-nominate",
  formPath: MENTOR_NOMINATE_PATH,
  thanksPath: MENTOR_NOMINATE_THANKS_PATH,
  returnPaths: MENTOR_NOMINATE_RETURN_PATHS,
  insertSql: "INSERT INTO mentor_nominations (created_at, status, payload) VALUES (?, 'new', ?) RETURNING id",
  parseForm: parseMentorNominationForm,
  noticeSubject: (n) => `Mentor submission: ${n.mentor_name}`,
  noticeLines: (n, id) => [
    "A new mentor submission is waiting in D1.",
    "",
    `Mentor program: ${n.mentor_name}`,
    `HQ: ${n.hq_city}, ${n.hq_county} County`,
    `Row: mentor_nominations.id = ${id ?? "unknown"}`,
    "",
    "Hour figures and contact details stay in D1 only.",
  ],
});
