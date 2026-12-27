// POST /api/join: account-gated automated Slack onboarding for email-verified
// Colorado Startups Community members only. Logs signed consent in D1
// `slack_join_requests`, emails the rotating SLACK_INVITE_URL via Resend to
// the verified session member's email (ignoring any spoofed form email),
// updates community_members / member_sources / member_quests, and when the
// newsletter checkbox is ticked updates member_preferences and syncs via the
// guarded Resend 950-contact check.
//
// Pipeline:
//   checkSameOriginCsrf -> IP rate limit -> readSessionMember (verified)
//   -> member rate limit -> readFormCapped -> honeypot -> speed check
//   -> validate (JoinRequestSchema with session email override)
//   -> turnstileError -> verify RESEND_API_KEY and SLACK_INVITE_URL secret
//   -> insert consent row into D1 (status 'new')
//   -> send Slack invite email via Resend (await)
//   -> mark row 'invited' with invite_sent_at
//   -> update community_members, member_sources, member_quests
//   -> optional member_preferences + guarded Resend Contacts opt-in + admin notify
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
import {
  checkSameOriginCsrf,
  COMMUNITY_CONSENT_VERSION,
  isEmailSuppressed,
  normalizeEmail,
  readSessionMember,
} from "../lib/auth";
import { errText } from "../lib/errors";
import {
  honeypotTripped,
  json,
  readFormCapped,
  redirect,
  submittedTooFast,
  turnstileError,
} from "../lib/forms";
import { notify } from "../lib/notify";
import { isRateLimited, webKey } from "../lib/ratelimit";
import {
  buildSlackInviteEmail,
  isSafeSlackInviteUrl,
  sendResendEmail,
  syncResendContactGuarded,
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
  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }

  const url = new URL(request.url);
  if (await isRateLimited(env.FORM_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return redirect(url, JOIN_PATH, "ratelimit");
  }

  const sessionMember = await readSessionMember(env.DB, request);
  if (!sessionMember) {
    return json({ error: "auth_required" }, 401);
  }
  if (sessionMember.email_verified_at === null) {
    return json({ error: "verification_required" }, 403);
  }

  if (await isRateLimited(env.FORM_RATE_LIMIT, `member:${sessionMember.id}:${ROUTE_PATH}`)) {
    return redirect(url, JOIN_PATH, "ratelimit");
  }

  const form = await readFormCapped(request);
  if (!form) {
    return redirect(url, JOIN_PATH, "invalid");
  }
  if (honeypotTripped(form)) {
    return redirect(url, JOIN_THANKS_PATH);
  }
  if (submittedTooFast(form)) {
    return redirect(url, JOIN_PATH, "verification");
  }

  const verifiedEmail = normalizeEmail(sessionMember.email);
  const parsed = parseJoinForm(form, { emailOverride: verifiedEmail });
  if (!parsed.ok) {
    console.log(`join: invalid fields ${parsed.fields.join(",")}`);
    // The form marks each named field; only JOIN_FIELDS names are sent.
    return redirect(url, joinPathWithInvalidFields(parsed.fields), "invalid");
  }

  const botCheck = await turnstileError(form, request, env);
  if (botCheck) return redirect(url, JOIN_PATH, botCheck);

  if (!env.RESEND_API_KEY || !isSafeSlackInviteUrl(env.SLACK_INVITE_URL)) {
    return redirect(url, JOIN_PATH, "unavailable");
  }

  const r = parsed.data;
  const nowDate = new Date();
  const now = nowDate.toISOString();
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
        verifiedEmail,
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
    return redirect(url, JOIN_PATH, "delivery");
  }

  const inviteEmail = buildSlackInviteEmail(r.first_name, env.SLACK_INVITE_URL.trim());
  const sent = await sendResendEmail(env.RESEND_API_KEY, {
    from: env.RESEND_FROM,
    to: verifiedEmail,
    ...inviteEmail,
  });
  if (sent !== "ok") return redirect(url, JOIN_PATH, sent === "invalid" ? "delivery" : sent);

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

  try {
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE community_members
         SET linkedin_url = COALESCE(NULLIF(?, ''), linkedin_url),
             consent_terms_at = COALESCE(consent_terms_at, ?),
             consent_privacy_at = COALESCE(consent_privacy_at, ?),
             consent_version = COALESCE(consent_version, ?),
             updated_at = ?
         WHERE id = ?`,
      ).bind(r.linkedin, now, now, COMMUNITY_CONSENT_VERSION, now, sessionMember.id),
      env.DB.prepare(
        `INSERT OR IGNORE INTO member_sources (member_id, source_channel, source_detail, recorded_at)
         VALUES (?, 'slack_join', NULL, ?)`,
      ).bind(sessionMember.id, now),
      env.DB.prepare(
        `INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at)
         VALUES (?, 'join_community', ?)`,
      ).bind(sessionMember.id, now),
    ]);
  } catch (err) {
    console.error("join: member update failed:", errText(err));
  }

  if (r.newsletter) {
    try {
      const suppressed = await isEmailSuppressed(env.DB, verifiedEmail);
      await env.DB.prepare(
        `INSERT INTO member_preferences
           (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, reopted_in_at, updated_at)
         VALUES (?, 1, 0, 0, 'private', ?, ?)
         ON CONFLICT(member_id) DO UPDATE SET
           newsletter_opt_in = 1,
           reopted_in_at = COALESCE(excluded.reopted_in_at, member_preferences.reopted_in_at),
           updated_at = excluded.updated_at`,
      )
        .bind(sessionMember.id, suppressed ? now : null, now)
        .run();
      if (env.RESEND_AUDIENCE_ID) {
        ctx.waitUntil(
          syncResendContactGuarded(
            env.DB,
            env,
            {
              memberId: sessionMember.id,
              email: verifiedEmail,
              firstName: r.first_name,
              lastName: r.last_name,
              optedIn: true,
              allowVerifiedReoptIn: true,
            },
            nowDate,
          ).catch((err) => {
            console.error("join: newsletter sync failed:", errText(err));
          }),
        );
      }
    } catch (err) {
      console.error("join: newsletter pref update failed:", errText(err));
    }
  }

  // Best effort: notify() never throws and logs a failed send.
  ctx.waitUntil(notify(env.FORM_EMAIL, joinNoticeSubject(r), joinNoticeBody(r, id, now)));

  return redirect(url, JOIN_THANKS_PATH);
}
