// POST /api/investor-nominate: private investor nominations into D1. Dollar
// figures never enter the notice email; the sweep clears them from unclaimed rows.

import {
  INVESTOR_NOMINATE_PATH,
  INVESTOR_NOMINATE_RETURN_PATHS,
  INVESTOR_NOMINATE_THANKS_PATH,
  parseInvestorNominationForm,
} from "../../src/lib/leaderboard/investor-nomination";
import { formIntake, makeSafeReturnTo, redirect, turnstileError } from "../lib/forms";
import { notify } from "../lib/notify";
import { recordVerifiedQuestFromSession } from "./quests";

const ROUTE_PATH = "/api/investor-nominate";
const safeReturnTo = makeSafeReturnTo(INVESTOR_NOMINATE_RETURN_PATHS, INVESTOR_NOMINATE_PATH);
export const INVESTOR_NOMINATION_RETENTION_DAYS = 180;

export const INVESTOR_NOMINATION_SWEEP_SQL =
  "UPDATE investor_nominations SET payload = json_remove(payload,'$.past_year_colorado_deployed_usd','$.past_year_colorado_deals_count','$.total_aum_usd','$.colorado_deployed_3yr_usd','$.past_year_invested_usd','$.colorado_deals_3yr_count','$.contact_name','$.contact_email'), " +
  "financials_deleted_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') " +
  "WHERE edition_id IS NULL AND financials_deleted_at IS NULL " +
  `AND created_at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-${INVESTOR_NOMINATION_RETENTION_DAYS} days')`;

/** Clears private figures and contact details from unclaimed rows. Returns the count. */
export async function sweepInvestorNominations(db: D1Database): Promise<number> {
  const result = await db.prepare(INVESTOR_NOMINATION_SWEEP_SQL).run();
  return result.meta.changes ?? 0;
}

export async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const intake = await formIntake(request, env, {
    path: ROUTE_PATH,
    formPath: INVESTOR_NOMINATE_PATH,
    thanksPath: INVESTOR_NOMINATE_THANKS_PATH,
    returnTo: (form) => safeReturnTo(form.get("return_to")),
  });
  if (intake instanceof Response) return intake;
  const { url, form, returnTo } = intake;

  const parsed = parseInvestorNominationForm(form);
  if (!parsed.ok) {
    console.log(`investor-nominate: invalid fields ${parsed.fields.join(",")}`);
    return redirect(url, returnTo, "invalid");
  }
  const botCheck = await turnstileError(form, request, env);
  if (botCheck) return redirect(url, returnTo, botCheck);

  const nomination = parsed.data;
  let id: number | undefined;
  try {
    const row = await env.DB.prepare(
      "INSERT INTO investor_nominations (created_at, status, payload) VALUES (?, 'new', ?) RETURNING id",
    )
      .bind(new Date().toISOString(), JSON.stringify(nomination))
      .first<{ id: number }>();
    id = row?.id;
  } catch (err) {
    console.error("investor-nominate: insert failed:", err instanceof Error ? err.message : err);
    return redirect(url, returnTo, "delivery");
  }

  ctx.waitUntil(
    notify(
      env.FORM_EMAIL,
      `Investor nomination: ${nomination.firm_name}`,
      [
        "A new investor nomination is waiting in D1.",
        "",
        `Firm: ${nomination.firm_name}`,
        `HQ: ${nomination.hq_city}, ${nomination.hq_county} County`,
        `Row: investor_nominations.id = ${id ?? "unknown"}`,
        "",
        "Financial figures and contact details stay in D1 only.",
      ].join("\n"),
    ),
  );
  await recordVerifiedQuestFromSession(request, env.DB, "explore_leaderboards");
  return redirect(url, INVESTOR_NOMINATE_THANKS_PATH);
}
