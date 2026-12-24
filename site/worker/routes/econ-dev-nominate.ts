// POST /api/econ-dev-nominate: private Economic Development & SBDC impact submissions into D1.
// Dollar figures, counts, and contacts stay in D1; unclaimed rows purge after 180 days.

import {
  ECON_DEV_NOMINATE_PATH,
  ECON_DEV_NOMINATE_RETURN_PATHS,
  ECON_DEV_NOMINATE_THANKS_PATH,
  parseEconDevNominationForm,
} from "../../src/lib/leaderboard/econ-dev-nomination";
import { createPrivateNominationHandler, runPrivateSweep } from "../lib/private-nomination";

export const ECON_DEV_NOMINATION_RETENTION_DAYS = 180;

export const ECON_DEV_NOMINATION_SWEEP_SQL =
  "UPDATE econ_dev_nominations SET payload = json_remove(payload,'$.past_year_capital_facilitated_usd','$.businesses_assisted_count','$.jobs_supported_count','$.contact_name','$.contact_email'), " +
  "financials_deleted_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') " +
  "WHERE edition_id IS NULL AND financials_deleted_at IS NULL " +
  `AND created_at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-${ECON_DEV_NOMINATION_RETENTION_DAYS} days')`;

/** Clears private capital/grant figures, counts, and contacts from unclaimed rows. */
export async function sweepEconDevNominations(db: D1Database): Promise<number> {
  return runPrivateSweep(db, ECON_DEV_NOMINATION_SWEEP_SQL);
}

export const handle = createPrivateNominationHandler({
  logLabel: "econ-dev-nominate",
  routePath: "/api/econ-dev-nominate",
  formPath: ECON_DEV_NOMINATE_PATH,
  thanksPath: ECON_DEV_NOMINATE_THANKS_PATH,
  returnPaths: ECON_DEV_NOMINATE_RETURN_PATHS,
  insertSql: "INSERT INTO econ_dev_nominations (created_at, status, payload) VALUES (?, 'new', ?) RETURNING id",
  parseForm: parseEconDevNominationForm,
  noticeSubject: (n) => `Economic development submission: ${n.org_name}`,
  noticeLines: (n, id) => [
    "A new economic development / SBDC submission is waiting in D1.",
    "",
    `Organization: ${n.org_name}`,
    `HQ: ${n.hq_city}, ${n.hq_county} County`,
    `Row: econ_dev_nominations.id = ${id ?? "unknown"}`,
    "",
    "Capital figures, business counts, and contact details stay in D1 only.",
  ],
});
