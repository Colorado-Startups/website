// POST /api/sponsor-nominate: private sponsor dollar submissions into D1.
// Dollar figures and contacts stay in D1; unclaimed rows purge after 180 days.

import {
  parseSponsorNominationForm,
  SPONSOR_NOMINATE_PATH,
  SPONSOR_NOMINATE_RETURN_PATHS,
  SPONSOR_NOMINATE_THANKS_PATH,
} from "../../src/lib/leaderboard/sponsor-nomination";
import { createPrivateNominationHandler, runPrivateSweep } from "../lib/private-nomination";

export const SPONSOR_NOMINATION_RETENTION_DAYS = 180;

export const SPONSOR_NOMINATION_SWEEP_SQL =
  "UPDATE sponsor_nominations SET payload = json_remove(payload,'$.past_year_sponsored_usd','$.in_kind_value_usd','$.programs_backed_count','$.contact_name','$.contact_email'), " +
  "financials_deleted_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') " +
  "WHERE edition_id IS NULL AND financials_deleted_at IS NULL " +
  `AND created_at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-${SPONSOR_NOMINATION_RETENTION_DAYS} days')`;

/** Clears private sponsor dollar figures and contacts from unclaimed rows. */
export async function sweepSponsorNominations(db: D1Database): Promise<number> {
  return runPrivateSweep(db, SPONSOR_NOMINATION_SWEEP_SQL);
}

export const handle = createPrivateNominationHandler({
  logLabel: "sponsor-nominate",
  routePath: "/api/sponsor-nominate",
  formPath: SPONSOR_NOMINATE_PATH,
  thanksPath: SPONSOR_NOMINATE_THANKS_PATH,
  returnPaths: SPONSOR_NOMINATE_RETURN_PATHS,
  insertSql: "INSERT INTO sponsor_nominations (created_at, status, payload) VALUES (?, 'new', ?) RETURNING id",
  parseForm: parseSponsorNominationForm,
  noticeSubject: (n) => `Sponsor submission: ${n.sponsor_name}`,
  noticeLines: (n, id) => [
    "A new sponsor submission is waiting in D1.",
    "",
    `Sponsor: ${n.sponsor_name}`,
    `HQ: ${n.hq_city}, ${n.hq_county} County`,
    `Row: sponsor_nominations.id = ${id ?? "unknown"}`,
    "",
    "Dollar figures and contact details stay in D1 only.",
  ],
});
