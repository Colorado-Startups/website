// POST /api/auth/verify: redeems a single-use verify_email or magic_login
// token, marks email_verified_at, applies a signed deferred email change when
// new_email + sig are supplied, updates last_login_at, and issues dual session
// cookies (cs_session HttpOnly + cs_logged_in hint).

import * as z from "zod";

import {
  buildSessionCookieHeaders,
  checkSameOriginCsrf,
  consumeAuthToken,
  createMemberSession,
  EMAIL_CHANGE_TOKEN_PREFIX,
  isEmailSuppressed,
  isValidEmail,
  jsonWithCookies,
  normalizeEmail,
  readJsonCapped,
  sha256Hex,
  toSafeMember,
  verifyEmailChangeSignature,
  type MemberRow,
} from "../../lib/auth";
import { FIELD_LIMITS } from "../../lib/config";
import { errText } from "../../lib/errors";
import { json } from "../../lib/forms";
import { isRateLimited, webKey } from "../../lib/ratelimit";
import {
  deleteResendEmail,
  syncResendContactGuarded,
  syncVerifiedNewsletterIfPending,
  unsubscribeResendEmail,
} from "../../lib/resend";
import { forwardServerEvent } from "../e";

const ROUTE_PATH = "/api/auth/verify";

const VerifySchema = z.object({
  token: z.string().min(16).max(256),
  purpose: z.enum(["verify_email", "magic_login"]).optional(),
  new_email: z.string().min(1).max(FIELD_LIMITS.email).optional(),
  sig: z.string().min(16).max(128).optional(),
});

export async function handle(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = VerifySchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const hasNewEmail = parsed.data.new_email !== undefined || parsed.data.sig !== undefined;
  let targetEmail: string | null = null;
  if (hasNewEmail) {
    if (!parsed.data.new_email || !parsed.data.sig) {
      return json({ error: "invalid" }, 400);
    }
    if (!env.PASSWORD_PEPPER) {
      return json({ error: "unavailable" }, 503);
    }
    targetEmail = normalizeEmail(parsed.data.new_email);
    if (!isValidEmail(targetEmail)) {
      return json({ error: "invalid" }, 400);
    }
  }

  const now = new Date();
  const nowIso = now.toISOString();

  let consumed: { memberId: string } | null = null;
  let matchedPurpose: "verify_email" | "magic_login" | null = null;

  if (hasNewEmail && targetEmail && parsed.data.sig && env.PASSWORD_PEPPER) {
    // Domain-separated hash ensures email-change links cannot downgrade to plain verify_email.
    const tokenHash = await sha256Hex(`${EMAIL_CHANGE_TOKEN_PREFIX}${parsed.data.token}`);
    const pending = await env.DB.prepare(
      `SELECT member_id FROM member_auth_tokens
       WHERE token_hash = ? AND purpose = 'verify_email' AND consumed_at IS NULL AND expires_at > ?`,
    )
      .bind(tokenHash, nowIso)
      .first<{ member_id: string }>();
    if (!pending) {
      return json({ error: "invalid_token" }, 400);
    }
    // Verify HMAC BEFORE consuming so tampered parameters cannot burn the token.
    const sigOk = await verifyEmailChangeSignature(
      env.PASSWORD_PEPPER,
      pending.member_id,
      targetEmail,
      tokenHash,
      parsed.data.sig,
    );
    if (!sigOk) {
      return json({ error: "invalid_token" }, 400);
    }
    const conflict = await env.DB.prepare(
      "SELECT id FROM community_members WHERE email = ? AND id != ?",
    )
      .bind(targetEmail, pending.member_id)
      .first<{ id: string }>();
    if (conflict) {
      return json({ error: "conflict" }, 409);
    }
    const row = await env.DB.prepare(
      `UPDATE member_auth_tokens
       SET consumed_at = ?
       WHERE token_hash = ? AND purpose = 'verify_email' AND consumed_at IS NULL AND expires_at > ?
       RETURNING member_id`,
    )
      .bind(nowIso, tokenHash, nowIso)
      .first<{ member_id: string }>();
    if (row) {
      consumed = { memberId: row.member_id };
      matchedPurpose = "verify_email";
    }
  } else {
    const purposes = parsed.data.purpose
      ? [parsed.data.purpose]
      : (["verify_email", "magic_login"] as const);
    for (const purpose of purposes) {
      consumed = await consumeAuthToken(env.DB, parsed.data.token, purpose, now);
      if (consumed) {
        matchedPurpose = purpose;
        break;
      }
    }
  }

  if (!consumed || !matchedPurpose) {
    return json({ error: "invalid_token" }, 400);
  }

  if (hasNewEmail && targetEmail) {
    const previous = await env.DB.prepare(
      "SELECT email, email_verified_at FROM community_members WHERE id = ?",
    )
      .bind(consumed.memberId)
      .first<{ email: string; email_verified_at: string | null }>();
    const hadVerifiedOldEmail = Boolean(
      previous?.email_verified_at && normalizeEmail(previous.email) !== targetEmail,
    );
    const suppressed = await isEmailSuppressed(env.DB, targetEmail);
    const syncStatus = suppressed ? "suppressed" : "pending";
    const previousEmailHash =
      hadVerifiedOldEmail && previous ? await sha256Hex(normalizeEmail(previous.email)) : null;
    const targetEmailHash = await sha256Hex(targetEmail);
    try {
      const stmts: D1PreparedStatement[] = [];
      if (hadVerifiedOldEmail && env.RESEND_API_KEY && previousEmailHash) {
        // Atomically move any old verified reservation solely into the hash-only
        // resend_contact_slots ledger (member_id = NULL) before resetting the
        // member's resend_synced = 0. Checking resend_synced = 1 inside SQL
        // prevents TOCTOU loss if a concurrent sync flipped 0 -> 1 after SELECT.
        stmts.push(
          env.DB.prepare(
            `INSERT INTO resend_contact_slots
               (email_sha256, status, claim_token, claim_expires_at, member_id, created_at, updated_at)
             SELECT ?, 'synced', NULL, NULL, NULL, ?, ?
             WHERE EXISTS (SELECT 1 FROM community_members WHERE id = ? AND resend_synced = 1)
             ON CONFLICT(email_sha256) DO UPDATE SET
               status = 'synced',
               claim_token = NULL,
               claim_expires_at = NULL,
               member_id = NULL,
               updated_at = excluded.updated_at
             WHERE resend_contact_slots.status = 'synced'`,
          ).bind(previousEmailHash, nowIso, nowIso, consumed.memberId),
        );
      }
      stmts.push(
        env.DB.prepare(
          `UPDATE community_members
           SET email = ?,
               email_normalized = ?,
               email_verified_at = ?,
               resend_contact_id = NULL,
               resend_synced = 0,
               resend_sync_status = ?,
               resend_claim_token = NULL,
               resend_claim_expires_at = NULL,
               resend_slot_owner = NULL,
               last_login_at = ?,
               updated_at = ?
           WHERE id = ?`,
        ).bind(
          targetEmail,
          targetEmail,
          nowIso,
          syncStatus,
          nowIso,
          nowIso,
          consumed.memberId,
        ),
        env.DB.prepare(
          `UPDATE resend_contact_slots
           SET member_id = NULL,
               updated_at = ?
           WHERE member_id = ?
             AND email_sha256 != ?`,
        ).bind(nowIso, consumed.memberId, targetEmailHash),
      );
      await env.DB.batch(stmts);
    } catch (err) {
      if (/UNIQUE constraint/i.test(errText(err))) {
        return json({ error: "conflict" }, 409);
      }
      console.error("auth verify email change failed:", errText(err));
      return json({ error: "unavailable" }, 503);
    }

    let removeOutcome: "ok" | "invalid" | "unavailable" | "delivery" | "skipped" = "skipped";
    if (hadVerifiedOldEmail && previous && previousEmailHash) {
      removeOutcome = await deleteResendEmail(env, previous.email);
      if (removeOutcome === "delivery") {
        removeOutcome = await deleteResendEmail(env, previous.email);
      }
      if (removeOutcome === "ok") {
        await env.DB.prepare(
          "DELETE FROM resend_contact_slots WHERE email_sha256 = ? AND status = 'synced'",
        )
          .bind(previousEmailHash)
          .run();
      } else if (removeOutcome !== "skipped") {
        await unsubscribeResendEmail(env, previous.email);
        console.warn(`auth verify previous email resend removal incomplete: outcome=${removeOutcome}`);
      }
    }

    if (!suppressed && (!hadVerifiedOldEmail || removeOutcome === "ok" || removeOutcome === "skipped")) {
      const prefs = await env.DB.prepare(
        "SELECT newsletter_opt_in FROM member_preferences WHERE member_id = ?",
      )
        .bind(consumed.memberId)
        .first<{ newsletter_opt_in: number }>();
      if (prefs?.newsletter_opt_in === 1) {
        await syncResendContactGuarded(
          env.DB,
          env,
          { memberId: consumed.memberId, email: targetEmail, optedIn: true },
          now,
        );
      }
    }
  } else {
    await env.DB.prepare(
      `UPDATE community_members
       SET email_verified_at = COALESCE(email_verified_at, ?),
           last_login_at = ?,
           updated_at = ?
       WHERE id = ?`,
    )
      .bind(nowIso, nowIso, nowIso, consumed.memberId)
      .run();
  }

  const member = await env.DB.prepare("SELECT * FROM community_members WHERE id = ?")
    .bind(consumed.memberId)
    .first<MemberRow>();
  if (!member) {
    return json({ error: "invalid_token" }, 400);
  }

  // Verified email completes Starter Quest 1 (Membership Badge).
  try {
    const questRes = await env.DB.prepare(
      `INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at)
       VALUES (?, 'join_community', ?)`,
    )
      .bind(member.id, nowIso)
      .run();
    if ((questRes.meta.changes ?? 0) > 0) {
      forwardServerEvent(request, env, ctx, "quest_complete", { where: "auth-verify", quest: "join_community" }, now);
    }
  } catch (err) {
    console.error("auth verify quest completion failed:", errText(err));
  }

  if (!hasNewEmail && matchedPurpose === "verify_email") {
    forwardServerEvent(request, env, ctx, "signup_step", { where: "auth-verify", step: "email_verified" }, now);
  }

  if (!hasNewEmail) {
    try {
      await syncVerifiedNewsletterIfPending(env.DB, env, member.id, now);
    } catch (err) {
      console.error("auth verify resend sync failed:", errText(err));
    }
  }

  const session = await createMemberSession(env.DB, member.id, now);
  return jsonWithCookies(
    { ok: true, purpose: matchedPurpose, member: toSafeMember(member) },
    200,
    buildSessionCookieHeaders(session.token),
  );
}
