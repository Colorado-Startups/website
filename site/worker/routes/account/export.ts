// GET /api/account/export: returns a downloadable JSON export of the
// authenticated member's data. Strictly omits password_hash, rater_hash,
// member_id, and all session or auth token hashes.

import { listMemberAiGrants } from "@colorado-startups/post-quantum-encrypted-logins/ai-connectors";
import { FAN_RATING_TARGET_TYPES, type FanRatingTargetType } from "@cs/shared";

import {
  isEmailSuppressed,
  normalizeEmail,
  readSessionMember,
  sha256Hex,
  toSafeMember,
} from "../../lib/auth";
import { json } from "../../lib/forms";
import { parseCriterionScores } from "../../lib/investor-ratings";
import { toSafePasskey } from "../auth/passkey";
import type { PasskeyRow } from "@colorado-startups/post-quantum-encrypted-logins/webauthn";

interface ExportFanRatingRow {
  edition: string;
  target_type: string;
  target_id: string;
  scores_json: string;
  weighted_score: number;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export async function handle(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }

  const emailVerified = member.email_verified_at !== null;
  const raterHash =
    emailVerified && env.ANON_ID_SALT
      ? await sha256Hex(`${env.ANON_ID_SALT}:${normalizeEmail(member.email)}`)
      : null;

  const [prefs, sources, quests, sessions, tokens, oauthIdentities, passkeys, totpRow, recoveryCount, aiAppConnections, suppressed, certifications, claims, claimEdits, fanRatingsRaw] = await Promise.all([
    env.DB.prepare(
      "SELECT newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, reopted_in_at, updated_at FROM member_preferences WHERE member_id = ?",
    )
      .bind(member.id)
      .first(),
    env.DB.prepare(
      "SELECT source_channel, source_detail, recorded_at FROM member_sources WHERE member_id = ? ORDER BY recorded_at ASC",
    )
      .bind(member.id)
      .all(),
    env.DB.prepare(
      "SELECT quest_id, completed_at FROM member_quests WHERE member_id = ? ORDER BY completed_at ASC",
    )
      .bind(member.id)
      .all(),
    env.DB.prepare(
      "SELECT created_at, expires_at, last_seen_at FROM member_sessions WHERE member_id = ? ORDER BY created_at DESC",
    )
      .bind(member.id)
      .all(),
    env.DB.prepare(
      "SELECT purpose, created_at, expires_at, consumed_at FROM member_auth_tokens WHERE member_id = ? ORDER BY created_at DESC",
    )
      .bind(member.id)
      .all(),
    env.DB.prepare(
      "SELECT provider, provider_username, ai_client_id, email_verified, created_at, last_used_at FROM member_oauth_identities WHERE member_id = ? ORDER BY created_at ASC",
    )
      .bind(member.id)
      .all(),
    env.DB.prepare(
      `SELECT credential_id, member_id, cose_alg, '' AS public_key_cose, 0 AS sign_count,
              aaguid, transports, backup_eligible, backup_state, nickname, created_at, updated_at, last_used_at
       FROM member_passkeys
       WHERE member_id = ?
       ORDER BY created_at DESC`,
    )
      .bind(member.id)
      .all<PasskeyRow>(),
    env.DB.prepare(
      `SELECT algorithm, digits, period, verified_at, created_at, updated_at
       FROM member_totp_factors
       WHERE member_id = ?`,
    )
      .bind(member.id)
      .first<{
        algorithm: string;
        digits: number;
        period: number;
        verified_at: string | null;
        created_at: string;
        updated_at: string;
      }>(),
    env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM member_recovery_codes WHERE member_id = ? AND consumed_at IS NULL",
    )
      .bind(member.id)
      .first<{ cnt: number }>(),
    listMemberAiGrants(env.DB, member.id, { includeRevoked: true, includeExpired: true }),
    isEmailSuppressed(env.DB, member.email),
    env.DB.prepare(
      "SELECT cert_version, score, passed, attested_at, created_at FROM member_certifications WHERE member_id = ? ORDER BY created_at DESC",
    )
      .bind(member.id)
      .all(),
    env.DB.prepare(
      `SELECT id, directory_type, entity_kind, target_id, display_name, website_url, linkedin_url,
              role_title, status, verification_method, cert_version, attested_at, verified_at,
              dispute_reason, created_at, updated_at
       FROM profile_claims
       WHERE member_id = ?
       ORDER BY created_at DESC`,
    )
      .bind(member.id)
      .all(),
    env.DB.prepare(
      `SELECT id, claim_id, payload_json, status, created_at, reviewed_at
       FROM profile_claim_edits
       WHERE member_id = ?
       ORDER BY created_at DESC`,
    )
      .bind(member.id)
      .all(),
    raterHash
      ? env.DB.prepare(
          `SELECT edition, target_type, target_id, scores_json, weighted_score, note, created_at, updated_at
           FROM fan_ratings
           WHERE member_id = ? OR (member_id IS NULL AND rater_hash = ?)
           ORDER BY updated_at DESC, created_at DESC`,
        )
          .bind(member.id, raterHash)
          .all<ExportFanRatingRow>()
      : env.DB.prepare(
          `SELECT edition, target_type, target_id, scores_json, weighted_score, note, created_at, updated_at
           FROM fan_ratings
           WHERE member_id = ?
           ORDER BY updated_at DESC, created_at DESC`,
        )
          .bind(member.id)
          .all<ExportFanRatingRow>(),
  ]);

  const fanRatings = (fanRatingsRaw.results ?? []).map((row) => {
    const validType = (FAN_RATING_TARGET_TYPES as readonly string[]).includes(row.target_type);
    const scores = validType
      ? parseCriterionScores(row.scores_json, row.target_type as FanRatingTargetType)
      : {};
    return {
      edition: row.edition,
      target_type: row.target_type,
      target_id: row.target_id,
      scores,
      weighted_score: row.weighted_score,
      note: row.note,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  });

  const payload = {
    exported_at: new Date().toISOString(),
    member: {
      ...toSafeMember(member),
      consent_terms_at: member.consent_terms_at,
      consent_privacy_at: member.consent_privacy_at,
      consent_version: member.consent_version,
      resend_sync_status: member.resend_sync_status,
      resend_synced_at: member.resend_synced_at,
    },
    preferences: prefs ?? null,
    sources: sources.results ?? [],
    quests: quests.results ?? [],
    fan_ratings: fanRatings,
    certifications: certifications.results ?? [],
    profile_claims: claims.results ?? [],
    profile_claim_edits: claimEdits.results ?? [],
    sessions: sessions.results ?? [],
    auth_tokens: tokens.results ?? [],
    oauth_identities: oauthIdentities.results ?? [],
    passkeys: (passkeys.results ?? []).map(toSafePasskey),
    totp: totpRow
      ? {
          enabled: totpRow.verified_at !== null,
          algorithm: totpRow.algorithm,
          digits: totpRow.digits,
          period: totpRow.period,
          verified_at: totpRow.verified_at,
          created_at: totpRow.created_at,
          updated_at: totpRow.updated_at,
        }
      : null,
    recovery_codes_remaining: recoveryCount?.cnt ?? 0,
    ai_app_connections: aiAppConnections,
    email_suppressed: suppressed,
  };

  return json(payload, 200, {
    "Content-Disposition": 'attachment; filename="colorado-startups-account-export.json"',
  });
}
