// POST /api/angel-nominate: private Angel Investor personal capital submissions into D1.
// Dollar figures, check counts, and contacts stay in D1; unclaimed rows purge after 180 days.

import {
  ANGEL_INVESTOR_NOMINATE_PATH,
  ANGEL_INVESTOR_NOMINATE_RETURN_PATHS,
  ANGEL_INVESTOR_NOMINATE_THANKS_PATH,
  parseAngelNominationForm,
} from "../../src/lib/leaderboard/angel-investor-nomination";
import { createPrivateNominationHandler, runPrivateSweep } from "../lib/private-nomination";

export const ANGEL_NOMINATION_RETENTION_DAYS = 180;

export const ANGEL_NOMINATION_SWEEP_SQL =
  "UPDATE angel_nominations SET payload = json_remove(payload,'$.past_year_personal_capital_usd','$.past_year_colorado_checks_count','$.contact_name','$.contact_email'), " +
  "financials_deleted_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') " +
  "WHERE edition_id IS NULL AND financials_deleted_at IS NULL " +
  `AND created_at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-${ANGEL_NOMINATION_RETENTION_DAYS} days')`;

/** Clears private personal capital figures, check counts, and contacts from unclaimed rows. */
export async function sweepAngelNominations(db: D1Database): Promise<number> {
  return runPrivateSweep(db, ANGEL_NOMINATION_SWEEP_SQL);
}

export const handle = createPrivateNominationHandler({
  logLabel: "angel-nominate",
  routePath: "/api/angel-nominate",
  formPath: ANGEL_INVESTOR_NOMINATE_PATH,
  thanksPath: ANGEL_INVESTOR_NOMINATE_THANKS_PATH,
  returnPaths: ANGEL_INVESTOR_NOMINATE_RETURN_PATHS,
  insertSql: "INSERT INTO angel_nominations (created_at, status, payload) VALUES (?, 'new', ?) RETURNING id",
  parseForm: parseAngelNominationForm,
  noticeSubject: (n) => `Angel investor submission: ${n.angel_name}`,
  noticeLines: (n, id) => [
    "A new angel investor submission is waiting in D1.",
    "",
    `Angel: ${n.angel_name}`,
    `HQ: ${n.hq_city}, ${n.hq_county} County`,
    `Row: angel_nominations.id = ${id ?? "unknown"}`,
    "",
    "Personal capital figures, check counts, and contact details stay in D1 only.",
  ],
});
