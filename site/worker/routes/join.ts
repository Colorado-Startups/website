// POST /api/join: automated Slack onboarding with Turnstile verification,
// mandatory Code of Conduct / Terms / Privacy Policy consent logged in D1
// `slack_join_requests`, and the rotating SLACK_INVITE_URL emailed via Resend.
//
// Pipeline:
//   formIntake (rate limit -> parse -> honeypot -> speed check)
//   -> validate (JoinRequestSchema, including all three consent checkboxes)
//   -> turnstileError
//   -> verify RESEND_API_KEY and SLACK_INVITE_URL secret
//   -> insert consent row into D1 (status 'new')
//   -> send Slack invite email via Resend (await)
//   -> mark row 'invited' with invite_sent_at
//   -> best-effort Resend Contacts opt-in (only if newsletter checked) + admin notify
//   -> 303 to /join/slack/thanks/
//
// Three rules shape this route:
//   - Never expose SLACK_INVITE_URL in HTML, redirects, responses or logs.
//   - Never fetch a user-supplied URL (BRIEF constraint 12). LinkedIn is stored as text.
//   - Logs name failing fields or error classes, never personal values or secrets.

import {
  JOIN_CONSENT_VERSION,
  JOIN_PATH,
  JOIN_THANKS_PATH,
  joinNoticeBody,
  joinNoticeSubject,
  joinPathWithInvalidFields,
  parseJoinForm,
} from "../../src/components/join/fields";
import { errText } from "../lib/errors";
import { formIntake, redirect, turnstileError } from "../lib/forms";
import { notify } from "../lib/notify";
import {
  buildSlackInviteEmail,
  isSafeSlackInviteUrl,
  sendResendEmail,
  syncLegacyResendContactGuarded,
} from "../lib/resend";

const ROUTE_PATH = "/api/join";

// Retention (privacy policy, Joining our Slack). A record is deleted
// JOIN_REQUEST_RETENTION_DAYS after it arrives, whatever its status. The
// weekly cron in worker/index.ts runs this, so no record outlives the limit
// by more than a week.
export const JOIN_REQUEST_RETENTION_DAYS = 90;

/** Runs the retention purge. Returns how many requests it deleted. */
export async function purgeJoinRequests(db: D1Database, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - JOIN_REQUEST_RETENTION_DAYS * 86_400_000).toISOString();
  const result = await db.prepare("DELETE FROM slack_join_requests WHERE created_at < ?").bind(cutoff).run();
  return result.meta.changes ?? 0;
}

// Takes one automated Slack onboarding post. Answers 303: to the thanks page,
// or back to the form with ?error=<reason>.
export async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const intake = await formIntake(request, env, {
    path: ROUTE_PATH,
    formPath: JOIN_PATH,
    thanksPath: JOIN_THANKS_PATH,
    returnTo: () => JOIN_PATH,
  });
  if (intake instanceof Response) return intake;
  const { url, form, returnTo } = intake;

  const parsed = parseJoinForm(form);
  if (!parsed.ok) {
    console.log(`join: invalid fields ${parsed.fields.join(",")}`);
    // The form marks each named field; only JOIN_FIELDS names are sent.
    return redirect(url, joinPathWithInvalidFields(parsed.fields), "invalid");
  }

  const botCheck = await turnstileError(form, request, env);
  if (botCheck) return redirect(url, returnTo, botCheck);

  if (!env.RESEND_API_KEY || !isSafeSlackInviteUrl(env.SLACK_INVITE_URL)) {
    return redirect(url, returnTo, "unavailable");
  }

  const r = parsed.data;
  const now = new Date().toISOString();
  let id: number | null = null;
  try {
    const row = await env.DB.prepare(
      `INSERT INTO slack_join_requests
         (created_at, status, first_name, last_name, email, linkedin, based, city, describes, heard, newsletter,
          consent_code_of_conduct, consent_terms, consent_privacy, consent_at, consent_version)
       VALUES (?, 'new', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, ?, ?) RETURNING id`,
    )
      .bind(
        now,
        r.first_name,
        r.last_name,
        r.email,
        r.linkedin,
        r.based,
        r.city,
        r.describes,
        r.heard,
        r.newsletter ? 1 : 0,
        now,
        JOIN_CONSENT_VERSION,
      )
      .first<{ id: number }>();
    id = row?.id ?? null;
  } catch (err) {
    console.error("join: insert failed:", err instanceof Error ? err.message : err);
    return redirect(url, returnTo, "delivery");
  }

  const inviteEmail = buildSlackInviteEmail(r.first_name, env.SLACK_INVITE_URL.trim());
  const sent = await sendResendEmail(env.RESEND_API_KEY, {
    from: env.RESEND_FROM,
    to: r.email,
    ...inviteEmail,
  });
  if (sent !== "ok") return redirect(url, returnTo, sent === "invalid" ? "delivery" : sent);

  if (id !== null) {
    try {
      await env.DB.prepare(
        "UPDATE slack_join_requests SET status = 'invited', decided_at = ?, invite_sent_at = ? WHERE id = ?",
      )
        .bind(now, now, id)
        .run();
    } catch (err) {
      console.error("join: status update failed:", err instanceof Error ? err.message : err);
    }
  }

  if (r.newsletter && env.RESEND_AUDIENCE_ID) {
    ctx.waitUntil(
      syncLegacyResendContactGuarded(env.DB, env, {
        email: r.email,
        firstName: r.first_name,
        lastName: r.last_name,
      }).catch((err) => {
        console.error("join: newsletter sync failed:", errText(err));
      }),
    );
  } else if (r.newsletter) {
    console.log("join: newsletter skipped: Resend not configured");
  }

  // Best effort: notify() never throws and logs a failed send.
  ctx.waitUntil(notify(env.FORM_EMAIL, joinNoticeSubject(r), joinNoticeBody(r, id, now)));

  return redirect(url, JOIN_THANKS_PATH);
}
