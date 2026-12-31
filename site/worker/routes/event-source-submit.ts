// POST /api/event-source-submit: verified-member intake for recurring calendar
// feeds (Luma, Meetup, ICS, or web page) stored in D1 `event_source_submissions`.
// Workers never fetch submitted URLs (strict SSRF isolation). Notices include
// public fields and a pre-filled GitHub add-source link only, never submitter PII.

import {
  buildAddSourceIssueUrl,
  EVENT_SOURCE_RETURN_PATHS,
  EVENT_SOURCE_SUBMIT_PATH,
  EVENT_SOURCE_THANKS_PATH,
  normalizeSourceUrlKey,
  parseEventSourceForm,
} from "../../src/lib/events/source-submit";
import { checkSameOriginCsrf, normalizeEmail, readSessionMember } from "../lib/auth";
import { errText } from "../lib/errors";
import {
  honeypotTripped,
  json,
  makeSafeReturnTo,
  readFormCapped,
  redirect,
  submittedTooFast,
  turnstileError,
} from "../lib/forms";
import { notify } from "../lib/notify";
import { isRateLimited, webKey } from "../lib/ratelimit";
import { recordVerifiedQuestFromSession } from "./quests";

const ROUTE_PATH = "/api/event-source-submit";
const safeReturnTo = makeSafeReturnTo(EVENT_SOURCE_RETURN_PATHS, EVENT_SOURCE_SUBMIT_PATH);
export const EVENT_SOURCE_RETENTION_DAYS = 90;

const cutoffIso = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

/** Deletes recurring calendar feed submissions older than 90 days. */
export async function purgeEventSourceSubmissions(db: D1Database): Promise<number> {
  const result = await db
    .prepare("DELETE FROM event_source_submissions WHERE created_at < ?")
    .bind(cutoffIso(EVENT_SOURCE_RETENTION_DAYS))
    .run();
  return result.meta.changes ?? 0;
}

export async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }

  const url = new URL(request.url);
  if (await isRateLimited(env.FORM_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return redirect(url, EVENT_SOURCE_SUBMIT_PATH, "ratelimit");
  }

  const sessionMember = await readSessionMember(env.DB, request);
  if (!sessionMember) {
    return json({ error: "auth_required" }, 401);
  }
  if (sessionMember.email_verified_at === null) {
    return json({ error: "verification_required" }, 403);
  }

  if (await isRateLimited(env.FORM_RATE_LIMIT, `member:${sessionMember.id}:${ROUTE_PATH}`)) {
    return redirect(url, EVENT_SOURCE_SUBMIT_PATH, "ratelimit");
  }

  const form = await readFormCapped(request);
  if (!form) {
    return redirect(url, EVENT_SOURCE_SUBMIT_PATH, "invalid");
  }
  const returnTo = safeReturnTo(form.get("return_to"));
  if (honeypotTripped(form)) {
    return redirect(url, EVENT_SOURCE_THANKS_PATH);
  }
  if (submittedTooFast(form)) {
    return redirect(url, returnTo, "verification");
  }

  const parsed = parseEventSourceForm(form);
  if (!parsed.ok) {
    console.log(`event-source-submit: invalid fields ${parsed.fields.join(",")}`);
    return redirect(url, returnTo, "invalid");
  }
  const source = parsed.data;

  const botCheck = await turnstileError(form, request, env);
  if (botCheck) return redirect(url, returnTo, botCheck);

  const verifiedEmail = normalizeEmail(sessionMember.email);
  const urlKey = normalizeSourceUrlKey(source.url);
  const feedKey = source.feed_url ? normalizeSourceUrlKey(source.feed_url) : "";
  const dedupKey = feedKey ? `feed:${feedKey}` : `url:${urlKey}`;

  let id: number | undefined;
  try {
    const recentCutoff = cutoffIso(EVENT_SOURCE_RETENTION_DAYS);
    const existingRows = await env.DB.prepare(
      `SELECT id, url, feed_url FROM event_source_submissions
       WHERE created_at >= ?
       ORDER BY id DESC
       LIMIT 200`,
    )
      .bind(recentCutoff)
      .all<{ id: number; url: string; feed_url: string | null }>();
    const duplicate = (existingRows.results ?? []).find((r) => {
      const rowKey = r.feed_url
        ? `feed:${normalizeSourceUrlKey(r.feed_url)}`
        : `url:${normalizeSourceUrlKey(r.url)}`;
      return rowKey === dedupKey;
    });
    if (duplicate) {
      await recordVerifiedQuestFromSession(request, env.DB, "explore_events");
      return redirect(url, EVENT_SOURCE_THANKS_PATH);
    }

    const row = await env.DB.prepare(
      `INSERT INTO event_source_submissions
       (created_at, status, name, url, feed_url, kind, region, notes, submitter_email)
       VALUES (?, 'new', ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    )
      .bind(
        new Date().toISOString(),
        source.name,
        source.url,
        source.feed_url,
        source.kind,
        source.region,
        source.notes,
        verifiedEmail,
      )
      .first<{ id: number }>();
    id = row?.id;
  } catch (err) {
    console.error("event-source-submit: insert failed:", errText(err));
    return redirect(url, returnTo, "delivery");
  }

  const issueUrl = buildAddSourceIssueUrl(source);
  ctx.waitUntil(
    notify(
      env.FORM_EMAIL,
      `Recurring calendar feed submitted: ${source.name}`,
      [
        "A verified member submitted a recurring calendar feed for the Colorado Startups calendar.",
        "",
        `Name: ${source.name}`,
        `Public URL (not fetched by Worker): ${source.url}`,
        ...(source.feed_url ? [`Feed URL (not fetched by Worker): ${source.feed_url}`] : []),
        `Kind: ${source.kind}`,
        `Region: ${source.region}`,
        `Row: event_source_submissions.id = ${id ?? "unknown"}`,
        "",
        `Open pre-filled onboarding issue: ${issueUrl}`,
      ].join("\n"),
    ),
  );
  await recordVerifiedQuestFromSession(request, env.DB, "explore_events");
  return redirect(url, EVENT_SOURCE_THANKS_PATH);
}
