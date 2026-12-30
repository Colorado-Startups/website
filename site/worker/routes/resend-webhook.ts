// POST /api/resend/webhook: verifies Resend/Svix webhook signatures over the
// raw body and suppresses permanently bounced or spam-complained recipients in
// append-only email_suppressions and newsletter_deliveries.
//
// Security & privacy notes:
//   - Fails closed (503) when RESEND_WEBHOOK_SECRET is unset.
//   - Rejects stale timestamps (> 5 minutes) and tampered payloads (400).
//   - Logs only event type and integer counts (never emails, bodies, or headers).

import { normalizeEmail, sha256Hex } from "../lib/auth";
import { json, readBodyCapped } from "../lib/forms";
import { verifySvixWebhookSignature } from "../lib/newsletter";

export const MAX_WEBHOOK_BYTES = 256 * 1024;

interface ResendWebhookEvent {
  type?: unknown;
  data?: {
    email_id?: unknown;
    to?: unknown;
    bounce?: { type?: unknown };
  };
}

function isPlausibleRecipient(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  return trimmed.length > 3 && trimmed.length <= 254 && trimmed.includes("@");
}

function jsonNoStore(body: unknown, status: number): Response {
  const res = json(body, status);
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex");
  return new Response(res.body, { status: res.status, headers });
}

export async function handle(request: Request, env: Env): Promise<Response> {
  const secret = env.RESEND_WEBHOOK_SECRET;
  if (!secret) {
    console.error("resend webhook: RESEND_WEBHOOK_SECRET unset");
    return jsonNoStore({ error: "unavailable" }, 503);
  }

  const bytes = await readBodyCapped(request, MAX_WEBHOOK_BYTES);
  if (!bytes) {
    console.warn("resend webhook refused: body missing or too large");
    return jsonNoStore({ error: "invalid" }, 400);
  }
  const rawBody = new TextDecoder().decode(bytes);
  const valid = await verifySvixWebhookSignature(
    rawBody,
    {
      id: request.headers.get("svix-id"),
      timestamp: request.headers.get("svix-timestamp"),
      signature: request.headers.get("svix-signature"),
    },
    secret,
  );
  if (!valid) {
    console.warn("resend webhook refused: signature");
    return jsonNoStore({ error: "verification" }, 400);
  }

  let event: ResendWebhookEvent;
  try {
    event = JSON.parse(rawBody) as ResendWebhookEvent;
  } catch {
    console.warn("resend webhook refused: invalid json");
    return jsonNoStore({ error: "invalid" }, 400);
  }

  const eventType = typeof event.type === "string" ? event.type : "";
  if (eventType !== "email.bounced" && eventType !== "email.complained") {
    return jsonNoStore({ received: true }, 200);
  }

  if (eventType === "email.bounced" && event.data?.bounce?.type === "Transient") {
    console.log("resend webhook: event=email.bounced transient=1 suppressed=0");
    return jsonNoStore({ received: true, suppressed: 0 }, 200);
  }

  const reason = eventType === "email.bounced" ? "resend_bounced" : "resend_complained";
  const deliveryStatus = eventType === "email.bounced" ? "bounced" : "complained";
  const recipients = Array.isArray(event.data?.to)
    ? event.data.to.filter(isPlausibleRecipient).slice(0, 100)
    : [];
  const resendEmailId =
    typeof event.data?.email_id === "string" && event.data.email_id.length > 0 && event.data.email_id.length <= 128
      ? event.data.email_id
      : null;

  const now = new Date();
  const nowIso = now.toISOString();
  let suppressedCount = 0;

  for (const rawEmail of recipients) {
    const normalized = normalizeEmail(rawEmail);
    const emailHash = await sha256Hex(normalized);
    // Escalate prior soft opt-outs (e.g. user_opt_out / one_click_unsubscribe)
    // to permanent resend_bounced / resend_complained so verified re-opt-in
    // can never override a hard bounce or spam complaint. Never deletes rows.
    const supRes = await env.DB.prepare(
      `INSERT INTO email_suppressions (email_sha256, reason, created_at)
       VALUES (?, ?, ?)
       ON CONFLICT(email_sha256) DO UPDATE SET
         reason = excluded.reason,
         created_at = excluded.created_at
       WHERE email_suppressions.reason NOT IN ('resend_bounced', 'resend_complained')`,
    )
      .bind(emailHash, reason, nowIso)
      .run();
    if ((supRes.meta?.changes ?? 0) > 0) suppressedCount += 1;

    const member = await env.DB.prepare(
      "SELECT id FROM community_members WHERE email_normalized = ? OR (email_normalized IS NULL AND LOWER(TRIM(email)) = ?)",
    )
      .bind(normalized, normalized)
      .first<{ id: string }>();

    if (member) {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO member_preferences
             (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, reopted_in_at, updated_at)
           VALUES (?, 0, 0, 0, 'private', NULL, ?)
           ON CONFLICT(member_id) DO UPDATE SET
             newsletter_opt_in = 0,
             reopted_in_at = NULL,
             updated_at = excluded.updated_at`,
        ).bind(member.id, nowIso),
        env.DB.prepare(
          `UPDATE community_members
           SET resend_sync_status = 'suppressed',
               resend_claim_token = NULL,
               resend_claim_expires_at = NULL,
               updated_at = ?
           WHERE id = ?`,
        ).bind(nowIso, member.id),
      ]);
    }

    if (resendEmailId) {
      await env.DB.prepare(
        "UPDATE newsletter_deliveries SET status = ?, updated_at = ? WHERE resend_email_id = ? AND email_sha256 = ?",
      )
        .bind(deliveryStatus, nowIso, resendEmailId, emailHash)
        .run();
    }
  }

  console.log(`resend webhook: event=${eventType} recipients=${recipients.length} suppressed=${suppressedCount}`);
  return jsonNoStore({ received: true, suppressed: suppressedCount }, 200);
}
