// GET/PATCH /api/account/preferences: manages communication preferences.
// Opting out of newsletter_opt_in appends the member's SHA-256 email hash to
// email_suppressions (append-only). Re-opting in while suppressed requires a
// verified email (email_verified_at IS NOT NULL) and records reopted_in_at
// without deleting the historical suppression row.

import * as z from "zod";

import {
  checkSameOriginCsrf,
  isEmailSuppressed,
  readJsonCapped,
  readSessionMember,
  recordEmailSuppression,
} from "../../lib/auth";
import { errText } from "../../lib/errors";
import { json } from "../../lib/forms";
import { isRateLimited, webKey } from "../../lib/ratelimit";
import { RESEND_CLAIM_LEASE_MS, syncResendContactGuarded, unsubscribeResendContact } from "../../lib/resend";

const ROUTE_PATH = "/api/account/preferences";

const PreferencesPatchSchema = z.object({
  newsletter_opt_in: z.boolean().optional(),
  product_updates_opt_in: z.boolean().optional(),
  events_opt_in: z.boolean().optional(),
});

interface PrefRow {
  newsletter_opt_in: number;
  product_updates_opt_in: number;
  events_opt_in: number;
  profile_visibility: string;
  reopted_in_at: string | null;
  updated_at: string;
}

export async function handle(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }

  const readPrefs = async () =>
    env.DB.prepare("SELECT * FROM member_preferences WHERE member_id = ?")
      .bind(member.id)
      .first<PrefRow>();

  if (request.method === "GET") {
    const prefs = await readPrefs();
    const suppressed = await isEmailSuppressed(env.DB, member.email);
    return json(
      {
        preferences: {
          newsletter_opt_in: prefs ? prefs.newsletter_opt_in === 1 : false,
          product_updates_opt_in: prefs ? prefs.product_updates_opt_in === 1 : false,
          events_opt_in: prefs ? prefs.events_opt_in === 1 : false,
          profile_visibility: prefs?.profile_visibility ?? "private",
          reopted_in_at: prefs?.reopted_in_at ?? null,
          suppressed,
          resend_sync_status: member.resend_sync_status,
          updated_at: prefs?.updated_at ?? member.updated_at,
        },
      },
      200,
    );
  }

  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = PreferencesPatchSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const current = await readPrefs();
  const suppressed = await isEmailSuppressed(env.DB, member.email);
  const now = new Date();
  const nowIso = now.toISOString();

  let newsletterOptIn = current ? current.newsletter_opt_in === 1 : false;
  let reoptedInAt = current?.reopted_in_at ?? null;
  let nowSuppressed = suppressed;

  if (parsed.data.newsletter_opt_in === false) {
    newsletterOptIn = false;
    await recordEmailSuppression(env.DB, member.email, "user_opt_out", now);
    nowSuppressed = true;
    await env.DB.prepare(
      `UPDATE community_members
       SET resend_sync_status = 'suppressed',
           resend_claim_token = NULL,
           resend_claim_expires_at = NULL,
           updated_at = ?
       WHERE id = ?`,
    )
      .bind(nowIso, member.id)
      .run();
  } else if (parsed.data.newsletter_opt_in === true) {
    if (suppressed && !member.email_verified_at) {
      return json({ error: "verification_required" }, 403);
    }
    newsletterOptIn = true;
    if (suppressed) {
      reoptedInAt = nowIso;
    }
  }

  const productUpdatesOptIn =
    parsed.data.product_updates_opt_in ?? (current ? current.product_updates_opt_in === 1 : false);
  const eventsOptIn = parsed.data.events_opt_in ?? (current ? current.events_opt_in === 1 : false);
  const visibility = current?.profile_visibility ?? "private";

  await env.DB.prepare(
    `INSERT INTO member_preferences
       (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, reopted_in_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(member_id) DO UPDATE SET
       newsletter_opt_in = excluded.newsletter_opt_in,
       product_updates_opt_in = excluded.product_updates_opt_in,
       events_opt_in = excluded.events_opt_in,
       reopted_in_at = excluded.reopted_in_at,
       updated_at = excluded.updated_at`,
  )
    .bind(
      member.id,
      newsletterOptIn ? 1 : 0,
      productUpdatesOptIn ? 1 : 0,
      eventsOptIn ? 1 : 0,
      visibility,
      reoptedInAt,
      nowIso,
    )
    .run();

  const staleCutoffIso = new Date(now.getTime() - RESEND_CLAIM_LEASE_MS).toISOString();
  const hasExpiredLease =
    member.resend_sync_status === "reserving" &&
    (member.resend_claim_expires_at !== null
      ? member.resend_claim_expires_at <= nowIso
      : member.updated_at <= staleCutoffIso);
  const needsRetry =
    member.resend_sync_status === "error" || member.resend_sync_status === "failed" || hasExpiredLease;
  if (member.email_verified_at) {
    const resendWork =
      parsed.data.newsletter_opt_in === false ||
      (parsed.data.newsletter_opt_in === undefined && needsRetry && !newsletterOptIn)
        ? unsubscribeResendContact(env.DB, env, { memberId: member.id, email: member.email }, now)
        : parsed.data.newsletter_opt_in === true ||
            (parsed.data.newsletter_opt_in === undefined && needsRetry && newsletterOptIn)
          ? syncResendContactGuarded(
              env.DB,
              env,
              { memberId: member.id, email: member.email, optedIn: true, allowVerifiedReoptIn: true },
              now,
            )
          : null;
    if (resendWork) {
      const trackedWork = resendWork.catch((err) => {
        console.error("account preferences resend sync failed:", errText(err));
      });
      if (ctx) {
        ctx.waitUntil(trackedWork);
      }
      await trackedWork;
    }
  }

  return json(
    {
      ok: true,
      preferences: {
        newsletter_opt_in: newsletterOptIn,
        product_updates_opt_in: productUpdatesOptIn,
        events_opt_in: eventsOptIn,
        profile_visibility: visibility,
        reopted_in_at: reoptedInAt,
        suppressed: nowSuppressed,
        updated_at: nowIso,
      },
    },
    200,
  );
}
