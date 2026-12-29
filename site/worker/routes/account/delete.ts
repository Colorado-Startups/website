// POST /api/account/delete: deletes the authenticated member's account.
// Records or preserves the SHA-256 hash in email_suppressions for verified
// email owners (email_verified_at !== null) when opted out or requested,
// deletes the community_members row (cascading sessions, auth tokens,
// preferences, sources, and quests), and clears dual auth cookies.

import * as z from "zod";

import {
  buildClearSessionCookieHeaders,
  checkSameOriginCsrf,
  jsonWithCookies,
  MAX_AUTH_JSON_BYTES,
  normalizeEmail,
  readSessionMember,
  recordEmailSuppression,
  sha256Hex,
} from "../../lib/auth";
import { json, readBodyCapped } from "../../lib/forms";
import { isRateLimited, webKey } from "../../lib/ratelimit";
import { deleteResendEmail, unsubscribeResendEmail } from "../../lib/resend";

const ROUTE_PATH = "/api/account/delete";

const DeleteSchema = z.object({
  suppress_email: z.boolean().optional(),
});

export async function handle(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }

  const bytes = await readBodyCapped(request, MAX_AUTH_JSON_BYTES);
  if (!bytes) return json({ error: "invalid" }, 400);

  let suppressRequested = false;
  const rawText = new TextDecoder().decode(bytes).trim();
  if (rawText.length > 0) {
    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawText);
    } catch {
      return json({ error: "invalid" }, 400);
    }
    const parsed = DeleteSchema.safeParse(rawJson);
    if (!parsed.success) return json({ error: "invalid" }, 400);
    suppressRequested = parsed.data.suppress_email === true;
  }

  const prefs = await env.DB.prepare(
    "SELECT newsletter_opt_in FROM member_preferences WHERE member_id = ?",
  )
    .bind(member.id)
    .first<{ newsletter_opt_in: number }>();
  const wasOptedOut = prefs !== null && prefs.newsletter_opt_in === 0;

  const isVerified = member.email_verified_at !== null;
  if (isVerified && (suppressRequested || wasOptedOut)) {
    await recordEmailSuppression(env.DB, member.email, "account_deleted");
  }

  const nowIso = new Date().toISOString();
  const emailHash = await sha256Hex(normalizeEmail(member.email));
  const existingSlot = await env.DB.prepare(
    "SELECT status FROM resend_contact_slots WHERE email_sha256 = ?",
  )
    .bind(emailHash)
    .first<{ status: string }>();

  // Atomically transfer any member-owned Resend slot into the hash-only
  // resend_contact_slots ledger and delete the community_members row in one
  // D1 batch. This eliminates both:
  //   1. Transient double-counting while the Resend DELETE request is in flight.
  //   2. Concurrent syncResendContactGuarded() deleting the retained slot row.
  // Never clobber an active legacy 'reserving' lease (status = 'reserving').
  // Run the atomic transfer+delete batch and Resend cleanup inside a promise
  // registered with ctx.waitUntil so a client disconnect after the DB batch
  // commits cannot abort remote contact removal.
  const finalizeDeletion = (async (): Promise<void> => {
    const [transferResult] = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO resend_contact_slots
           (email_sha256, status, claim_token, claim_expires_at, member_id, created_at, updated_at)
         SELECT ?, 'synced', NULL, NULL, ?, ?, ?
         WHERE EXISTS (SELECT 1 FROM community_members WHERE id = ? AND resend_synced = 1)
         ON CONFLICT(email_sha256) DO UPDATE SET
           status = 'synced',
           claim_token = NULL,
           claim_expires_at = NULL,
           member_id = COALESCE(resend_contact_slots.member_id, excluded.member_id),
           updated_at = excluded.updated_at
         WHERE resend_contact_slots.status = 'synced'`,
      ).bind(emailHash, member.id, nowIso, nowIso, member.id),
      env.DB.prepare("DELETE FROM community_members WHERE id = ?").bind(member.id),
    ]);

    const transferredSlot = (transferResult?.meta.changes ?? 0) > 0;
    // Only verified email owners may delete or unsubscribe a matching Resend
    // contact; unverified sessions leave any transferred or legacy slot retained
    // so an attacker cannot delete another subscriber's contact.
    const shouldRemoveRemote = isVerified && (transferredSlot || existingSlot?.status === "synced");
    if (shouldRemoveRemote) {
      let removeOutcome = await deleteResendEmail(env, member.email);
      if (removeOutcome === "delivery") {
        removeOutcome = await deleteResendEmail(env, member.email);
      }
      if (removeOutcome === "ok") {
        await env.DB.prepare(
          "DELETE FROM resend_contact_slots WHERE email_sha256 = ? AND status = 'synced'",
        )
          .bind(emailHash)
          .run();
      } else if (removeOutcome !== "skipped") {
        await unsubscribeResendEmail(env, member.email);
        console.warn(`account delete resend removal incomplete: outcome=${removeOutcome}`);
      }
    }
  })();

  ctx?.waitUntil(finalizeDeletion);
  await finalizeDeletion;

  return jsonWithCookies({ ok: true, deleted: true }, 200, buildClearSessionCookieHeaders());
}
