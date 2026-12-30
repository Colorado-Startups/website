// POST /api/event-submit: public event submissions validated automatically and
// published directly into D1 (status = 'published'). The notice names the event
// and row only; the submitter's email stays out of email and all public feeds.

import {
  DEFAULT_EVENT_DURATION_MS,
  formatDenverIso,
  normalizeEventTitleKey,
  validateAutoPublishEvent,
} from "../../src/lib/events/auto-publish";
import {
  EVENT_SUBMIT_PATH,
  EVENT_SUBMIT_RETURN_PATHS,
  EVENT_SUBMIT_THANKS_PATH,
  parseEventSubmissionForm,
} from "../../src/lib/events/submit";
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

const ROUTE_PATH = "/api/event-submit";
const safeReturnTo = makeSafeReturnTo(EVENT_SUBMIT_RETURN_PATHS, EVENT_SUBMIT_PATH);
export const EVENT_SUBMISSION_RETENTION_DAYS = 90;

const cutoffIso = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

/**
 * Enforces 90-day retention: scrubs private submitter_email/notes on every row
 * older than 90 days, and deletes expired or non-published rows so future
 * auto-published events (up to 366 days out) stay live until they end.
 */
export async function purgeEventSubmissions(db: D1Database): Promise<number> {
  const cutoff = cutoffIso(EVENT_SUBMISSION_RETENTION_DAYS);
  await db
    .prepare(
      `UPDATE event_submissions
       SET submitter_email = NULL, notes = NULL
       WHERE created_at < ? AND (submitter_email IS NOT NULL OR notes IS NOT NULL)`,
    )
    .bind(cutoff)
    .run();
  const defaultDurationModifier = `+${Math.round(DEFAULT_EVENT_DURATION_MS / 1000)} seconds`;
  const result = await db
    .prepare(
      `DELETE FROM event_submissions
       WHERE created_at < ?
         AND (status != 'published' OR COALESCE(datetime(end_iso), datetime(start_iso, ?)) < datetime('now'))`,
    )
    .bind(cutoff, defaultDurationModifier)
    .run();
  return result.meta.changes ?? 0;
}

export async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }

  const url = new URL(request.url);
  if (await isRateLimited(env.FORM_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return redirect(url, EVENT_SUBMIT_PATH, "ratelimit");
  }

  const sessionMember = await readSessionMember(env.DB, request);
  if (!sessionMember) {
    return json({ error: "auth_required" }, 401);
  }
  if (sessionMember.email_verified_at === null) {
    return json({ error: "verification_required" }, 403);
  }

  if (await isRateLimited(env.FORM_RATE_LIMIT, `member:${sessionMember.id}:${ROUTE_PATH}`)) {
    return redirect(url, EVENT_SUBMIT_PATH, "ratelimit");
  }

  const form = await readFormCapped(request);
  if (!form) {
    return redirect(url, EVENT_SUBMIT_PATH, "invalid");
  }
  const returnTo = safeReturnTo(form.get("return_to"));
  if (honeypotTripped(form)) {
    return redirect(url, EVENT_SUBMIT_THANKS_PATH);
  }
  if (submittedTooFast(form)) {
    return redirect(url, returnTo, "verification");
  }

  const parsed = parseEventSubmissionForm(form);
  if (!parsed.ok) {
    console.log(`event-submit: invalid fields ${parsed.fields.join(",")}`);
    return redirect(url, returnTo, "invalid");
  }
  const event = parsed.data;
  const safety = validateAutoPublishEvent(event);
  if (!safety.ok) {
    console.log(`event-submit: rejected ${safety.reasons.join(",")}`);
    return redirect(url, returnTo, "invalid");
  }
  const botCheck = await turnstileError(form, request, env);
  if (botCheck) return redirect(url, returnTo, botCheck);

  const verifiedEmail = normalizeEmail(sessionMember.email);
  const startIso = formatDenverIso(Date.parse(event.start_iso));
  const endIso = event.end_iso ? formatDenverIso(Date.parse(event.end_iso)) : null;
  const canonicalUrl = event.url ? new URL(event.url).href : null;

  let id: number | undefined;
  try {
    const targetTitleKey = normalizeEventTitleKey(event.title);
    const candidates = await env.DB.prepare(
      `SELECT id, title FROM event_submissions
       WHERE status = 'published' AND datetime(start_iso) = datetime(?)
       LIMIT 50`,
    )
      .bind(startIso)
      .all<{ id: number; title: string }>();
    const existing = (candidates.results ?? []).find(
      (r) => normalizeEventTitleKey(r.title) === targetTitleKey,
    );
    if (existing) {
      await recordVerifiedQuestFromSession(request, env.DB, "explore_events");
      return redirect(url, EVENT_SUBMIT_THANKS_PATH);
    }

    const row = await env.DB.prepare(
      `INSERT INTO event_submissions
       (created_at, status, title, start_iso, end_iso, location, url, organizer, region, notes, submitter_email)
       VALUES (?, 'published', ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    )
      .bind(
        new Date().toISOString(),
        event.title,
        startIso,
        endIso,
        event.location,
        canonicalUrl,
        event.organizer,
        event.region,
        event.notes,
        verifiedEmail,
      )
      .first<{ id: number }>();
    id = row?.id;
  } catch (err) {
    console.error("event-submit: insert failed:", errText(err));
    return redirect(url, returnTo, "delivery");
  }

  ctx.waitUntil(
    notify(
      env.FORM_EMAIL,
      `Event published: ${event.title}`,
      [
        "A new event was automatically published to the Colorado Startups calendar.",
        "",
        `Title: ${event.title}`,
        `Start: ${startIso}`,
        `Organizer: ${event.organizer}`,
        `Region: ${event.region}`,
        `Row: event_submissions.id = ${id ?? "unknown"}`,
      ].join("\n"),
    ),
  );
  await recordVerifiedQuestFromSession(request, env.DB, "explore_events");
  return redirect(url, EVENT_SUBMIT_THANKS_PATH);
}
