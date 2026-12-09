// POST /api/event-submit: public event submissions into D1. The notice names
// the event and row only; the submitter's email stays out of email.

import {
  EVENT_SUBMIT_PATH,
  EVENT_SUBMIT_RETURN_PATHS,
  EVENT_SUBMIT_THANKS_PATH,
  parseEventSubmissionForm,
} from "../../src/lib/events/submit";
import { formIntake, makeSafeReturnTo, redirect, turnstileError } from "../lib/forms";
import { notify } from "../lib/notify";

const ROUTE_PATH = "/api/event-submit";
const safeReturnTo = makeSafeReturnTo(EVENT_SUBMIT_RETURN_PATHS, EVENT_SUBMIT_PATH);
export const EVENT_SUBMISSION_RETENTION_DAYS = 90;

const cutoffIso = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

/** Deletes submitted events older than the retention limit. Returns the count. */
export async function purgeEventSubmissions(db: D1Database): Promise<number> {
  const result = await db
    .prepare("DELETE FROM event_submissions WHERE created_at < ?")
    .bind(cutoffIso(EVENT_SUBMISSION_RETENTION_DAYS))
    .run();
  return result.meta.changes ?? 0;
}

export async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const intake = await formIntake(request, env, {
    path: ROUTE_PATH,
    formPath: EVENT_SUBMIT_PATH,
    thanksPath: EVENT_SUBMIT_THANKS_PATH,
    returnTo: (form) => safeReturnTo(form.get("return_to")),
  });
  if (intake instanceof Response) return intake;
  const { url, form, returnTo } = intake;

  const parsed = parseEventSubmissionForm(form);
  if (!parsed.ok) {
    console.log(`event-submit: invalid fields ${parsed.fields.join(",")}`);
    return redirect(url, returnTo, "invalid");
  }
  const botCheck = await turnstileError(form, request, env);
  if (botCheck) return redirect(url, returnTo, botCheck);

  const event = parsed.data;
  let id: number | undefined;
  try {
    const row = await env.DB.prepare(
      `INSERT INTO event_submissions
       (created_at, status, title, start_iso, end_iso, location, url, organizer, region, notes, submitter_email)
       VALUES (?, 'new', ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    )
      .bind(
        new Date().toISOString(),
        event.title,
        event.start_iso,
        event.end_iso,
        event.location,
        event.url,
        event.organizer,
        event.region,
        event.notes,
        event.submitter_email,
      )
      .first<{ id: number }>();
    id = row?.id;
  } catch (err) {
    console.error("event-submit: insert failed:", err instanceof Error ? err.message : err);
    return redirect(url, returnTo, "delivery");
  }

  ctx.waitUntil(
    notify(
      env.FORM_EMAIL,
      `Event submission: ${event.title}`,
      [
        "A new event submission is waiting in D1.",
        "",
        `Title: ${event.title}`,
        `Start: ${event.start_iso}`,
        `Organizer: ${event.organizer}`,
        `Row: event_submissions.id = ${id ?? "unknown"}`,
      ].join("\n"),
    ),
  );
  return redirect(url, EVENT_SUBMIT_THANKS_PATH);
}
