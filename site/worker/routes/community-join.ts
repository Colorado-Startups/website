// POST /api/community/join: unified community onboarding endpoint.
// Runs CSRF check, rate limit, Turnstile verification, consent check,
// append-only suppression check, D1 member upsert (separate from
// founders_waitlist), guarded Resend Contacts sync (RESEND_FREE_CONTACT_CAP = 950),
// optional Slack invite email, and completes the join_community quest.
// Never logs emails, names, tokens, or Slack invite URLs.

import * as z from "zod";

import {
  checkSameOriginCsrf,
  COMMUNITY_CONSENT_VERSION,
  isEmailSuppressed,
  isValidEmail,
  normalizeEmail,
  readJsonCapped,
} from "../lib/auth";
import { FIELD_LIMITS } from "../lib/config";
import { errText } from "../lib/errors";
import { json } from "../lib/forms";
import { isRateLimited, webKey } from "../lib/ratelimit";
import {
  buildSlackInviteEmail,
  isSafeSlackInviteUrl,
  sendResendEmail,
  syncResendContactGuarded,
  type GuardedResendSyncStatus,
} from "../lib/resend";
import { verifyTurnstile } from "../lib/turnstile";
import { singleLine } from "../lib/validate";

const ROUTE_PATH = "/api/community/join";

const CommunityJoinSchema = z.object({
  email: z.string().min(1).max(FIELD_LIMITS.email),
  first_name: z.string().min(1).max(FIELD_LIMITS.name),
  last_name: z.string().max(FIELD_LIMITS.name).optional(),
  region: z.string().max(80).optional(),
  source_channel: z.string().max(64).optional(),
  source_detail: z.string().max(120).optional(),
  newsletter_opt_in: z.boolean().optional(),
  join_slack: z.boolean().optional(),
  consent_terms: z.literal(true),
  consent_privacy: z.literal(true),
  turnstileToken: z.string().min(1).max(4096).optional(),
  turnstile_token: z.string().min(1).max(4096).optional(),
  "cf-turnstile-response": z.string().min(1).max(4096).optional(),
});

export async function handle(request: Request, env: Env): Promise<Response> {
  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = CommunityJoinSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const data = parsed.data;
  const email = normalizeEmail(data.email);
  if (!isValidEmail(email)) return json({ error: "invalid" }, 400);

  const firstName = singleLine(data.first_name);
  if (!firstName) return json({ error: "invalid" }, 400);
  const lastName = data.last_name ? singleLine(data.last_name) || "" : "";
  const displayName = lastName ? `${firstName} ${lastName}`.slice(0, FIELD_LIMITS.name) : firstName;
  const region = data.region ? singleLine(data.region) || null : null;
  const sourceChannel = data.source_channel
    ? singleLine(data.source_channel).replace(/[^a-z0-9_-]/gi, "_").toLowerCase().slice(0, 64) || "community_join"
    : "community_join";
  const sourceDetail = data.source_detail ? singleLine(data.source_detail).slice(0, 120) || null : null;
  const turnstileToken = data.turnstileToken ?? data.turnstile_token ?? data["cf-turnstile-response"] ?? "";
  if (!turnstileToken) return json({ error: "invalid" }, 400);

  if (!env.TURNSTILE_SECRET_KEY) {
    return json({ error: "unavailable" }, 503);
  }
  const human = await verifyTurnstile(
    turnstileToken,
    env.TURNSTILE_SECRET_KEY,
    request.headers.get("CF-Connecting-IP"),
  );
  if (!human) {
    return json({ error: "verification" }, 403);
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const suppressed = await isEmailSuppressed(env.DB, email);
  const wantNewsletter = data.newsletter_opt_in === true && !suppressed;
  const initialSyncStatus: GuardedResendSyncStatus = suppressed ? "suppressed" : "skipped";

  let memberId: string;
  try {
    const existing = await env.DB.prepare(
      "SELECT id, display_name, region, resend_sync_status FROM community_members WHERE email = ?",
    )
      .bind(email)
      .first<{ id: string; display_name: string | null; region: string | null; resend_sync_status: string }>();

    if (existing) {
      memberId = existing.id;
      await env.DB.prepare(
        `UPDATE community_members
         SET display_name = COALESCE(display_name, ?),
             region = COALESCE(region, ?),
             consent_terms_at = ?,
             consent_privacy_at = ?,
             consent_version = ?,
             resend_sync_status = CASE WHEN ? = 1 THEN 'suppressed' ELSE resend_sync_status END,
             updated_at = ?
         WHERE id = ?`,
      )
        .bind(displayName, region, nowIso, nowIso, COMMUNITY_CONSENT_VERSION, suppressed ? 1 : 0, nowIso, memberId)
        .run();

      await env.DB.prepare(
        `INSERT INTO member_preferences
           (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, updated_at)
         VALUES (?, ?, 0, 0, 'private', ?)
         ON CONFLICT(member_id) DO UPDATE SET
           newsletter_opt_in = CASE
             WHEN ? = 1 THEN 0
             WHEN ? = 1 THEN 1
             ELSE newsletter_opt_in
           END,
           updated_at = ?`,
      )
        .bind(memberId, wantNewsletter ? 1 : 0, nowIso, suppressed ? 1 : 0, wantNewsletter ? 1 : 0, nowIso)
        .run();
    } else {
      memberId = crypto.randomUUID();
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO community_members
             (id, email, password_hash, display_name, region, consent_terms_at, consent_privacy_at, consent_version, resend_sync_status, created_at, updated_at)
           VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          memberId,
          email,
          displayName,
          region,
          nowIso,
          nowIso,
          COMMUNITY_CONSENT_VERSION,
          suppressed ? "suppressed" : "pending",
          nowIso,
          nowIso,
        ),
        env.DB.prepare(
          `INSERT INTO member_preferences
             (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, updated_at)
           VALUES (?, ?, 0, 0, 'private', ?)`,
        ).bind(memberId, wantNewsletter ? 1 : 0, nowIso),
      ]);
    }

    await env.DB.batch([
      env.DB.prepare(
        `INSERT OR IGNORE INTO member_sources (member_id, source_channel, source_detail, recorded_at)
         VALUES (?, ?, ?, ?)`,
      ).bind(memberId, sourceChannel, sourceDetail, nowIso),
      env.DB.prepare(
        `INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at)
         VALUES (?, 'join_community', ?)`,
      ).bind(memberId, nowIso),
    ]);
  } catch (err) {
    console.error("community join db failed:", errText(err));
    return json({ error: "unavailable" }, 503);
  }

  let syncStatus: GuardedResendSyncStatus = initialSyncStatus;
  if (wantNewsletter) {
    syncStatus = await syncResendContactGuarded(
      env.DB,
      env,
      {
        memberId,
        email,
        firstName,
        lastName: lastName || undefined,
        optedIn: true,
      },
      now,
    );
  }

  let slackInviteSent = false;
  if (data.join_slack === true && !suppressed && env.RESEND_API_KEY && isSafeSlackInviteUrl(env.SLACK_INVITE_URL)) {
    const inviteEmail = buildSlackInviteEmail(firstName, env.SLACK_INVITE_URL.trim());
    const outcome = await sendResendEmail(env.RESEND_API_KEY, {
      from: env.RESEND_FROM,
      to: email,
      ...inviteEmail,
    });
    slackInviteSent = outcome === "ok";
  }

  return json(
    {
      ok: true,
      member_id: memberId,
      suppressed,
      resend_sync_status: syncStatus,
      slack_invite_sent: slackInviteSent,
      quest_completed: "join_community",
    },
    200,
  );
}
