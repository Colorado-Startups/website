// GET/POST/PATCH /api/claims: unified profile claim workflow across all 6
// Colorado Startups directories and leaderboards:
//   startuper, startup, investor (firms & individual angels),
//   mentor (programs & individual mentors), sponsor, economic-development.
//
// Requires: authenticated session + verified email + current Steward
// Certification (CLAIM_CERT_VERSION).
// Never fetches user-supplied URLs. Never puts claimant PII in notice emails.

import { CLAIM_CERT_VERSION, ClaimCreateSchema, ClaimPatchSchema } from "@cs/shared";

import { checkSameOriginCsrf, readJsonCapped, readSessionMember } from "../../lib/auth";
import {
  findListedEntity,
  formatPublicClaim,
  getActiveCertification,
  resolveClaimVerification,
  type ProfileClaimRow,
} from "../../lib/claims";
import { errText } from "../../lib/errors";
import { json } from "../../lib/forms";
import { notify } from "../../lib/notify";
import { isRateLimited, webKey } from "../../lib/ratelimit";
import { loadOpenData } from "../../mcp/data";

const ROUTE_PATH = "/api/claims";

export async function handle(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }

  if (request.method === "GET") {
    const [cert, claimsRes, editsRes] = await Promise.all([
      getActiveCertification(env.DB, member.id, CLAIM_CERT_VERSION),
      env.DB.prepare(
        "SELECT * FROM profile_claims WHERE member_id = ? ORDER BY created_at DESC LIMIT 100",
      )
        .bind(member.id)
        .all<ProfileClaimRow>(),
      env.DB.prepare(
        `SELECT id, claim_id, payload_json, status, created_at, reviewed_at
         FROM profile_claim_edits
         WHERE member_id = ?
         ORDER BY created_at DESC
         LIMIT 100`,
      )
        .bind(member.id)
        .all<{
          id: string;
          claim_id: string;
          payload_json: string;
          status: string;
          created_at: string;
          reviewed_at: string | null;
        }>(),
    ]);

    return json(
      {
        cert_version: CLAIM_CERT_VERSION,
        email_verified: member.email_verified_at !== null,
        certified: cert !== null,
        claims: (claimsRes.results ?? []).map(formatPublicClaim),
        edit_requests: (editsRes.results ?? []).map((e) => {
          let payload: unknown = null;
          try {
            payload = JSON.parse(e.payload_json);
          } catch {
            payload = null;
          }
          return {
            id: e.id,
            claim_id: e.claim_id,
            payload,
            status: e.status,
            created_at: e.created_at,
            reviewed_at: e.reviewed_at,
          };
        }),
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

  if (request.method === "PATCH") {
    const parsed = ClaimPatchSchema.safeParse(body.data);
    if (!parsed.success) return json({ error: "invalid" }, 400);

    const existing = await env.DB.prepare(
      "SELECT * FROM profile_claims WHERE id = ? AND member_id = ?",
    )
      .bind(parsed.data.claim_id, member.id)
      .first<ProfileClaimRow>();
    if (!existing) {
      return json({ error: "not_found" }, 404);
    }

    const nowIso = new Date().toISOString();
    if (parsed.data.action === "unclaim") {
      const updated = await env.DB.prepare(
        `UPDATE profile_claims
         SET status = 'revoked', updated_at = ?
         WHERE id = ? AND member_id = ? AND status IN ('pending', 'verified', 'disputed')`,
      )
        .bind(nowIso, existing.id, member.id)
        .run();
      if ((updated.meta?.changes ?? 0) === 0) {
        return json({ error: "not_found" }, 404);
      }
      return json({ ok: true, claim_id: existing.id, status: "revoked" }, 200);
    }

    if (existing.status !== "verified") {
      return json({ error: "claim_not_verified" }, 409);
    }

    const editId = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO profile_claim_edits (id, claim_id, member_id, payload_json, status, created_at)
       VALUES (?, ?, ?, ?, 'pending', ?)`,
    )
      .bind(editId, existing.id, member.id, JSON.stringify(parsed.data.payload), nowIso)
      .run();

    const targetLine =
      existing.directory_type === "startuper" ? "personal-profile" : (existing.target_id ?? "unlisted");
    await notify(
      env.FORM_EMAIL,
      `Profile edit request: ${existing.directory_type}`,
      [
        "A verified steward submitted a profile edit request.",
        "",
        `Directory: ${existing.directory_type}`,
        `Target: ${targetLine}`,
        `Edit row: profile_claim_edits.id = ${editId}`,
        "",
        "No personal contact details are included in this notice.",
      ].join("\n"),
    );

    return json({ ok: true, edit_id: editId, status: "pending" }, 201);
  }

  // POST: create a new claim (or dispute if another member already holds verified ownership).
  if (!member.email_verified_at) {
    return json({ error: "verification_required" }, 403);
  }
  const cert = await getActiveCertification(env.DB, member.id, CLAIM_CERT_VERSION);
  if (!cert) {
    return json({ error: "certification_required" }, 403);
  }

  const parsed = ClaimCreateSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const data = parsed.data;
  const targetId = data.directory_type === "startuper" ? member.id : (data.target_id ?? null);

  if (data.directory_type !== "startuper" && data.entity_kind === "individual" && !data.linkedin_url) {
    // Individual angel and individual mentor claims require a text-only LinkedIn URL for manual review.
    return json({ error: "linkedin_required" }, 400);
  }

  const openData = data.directory_type !== "startuper" && targetId
    ? await loadOpenData(env.ASSETS)
    : null;
  const listedEntity =
    openData && targetId ? findListedEntity(openData, data.directory_type, targetId, data.entity_kind) : null;

  const existingVerifiedByOther =
    data.directory_type !== "startuper" && targetId
      ? (await env.DB.prepare(
          `SELECT 1 AS hit FROM profile_claims
           WHERE directory_type = ? AND entity_kind = ? AND target_id = ? AND status = 'verified' AND member_id != ?
           LIMIT 1`,
        )
          .bind(data.directory_type, data.entity_kind, targetId, member.id)
          .first<{ hit: number }>()) !== null
      : false;

  const outcome = resolveClaimVerification({
    directoryType: data.directory_type,
    entityKind: data.entity_kind,
    memberEmail: member.email,
    listedEntity,
    existingVerifiedByOther,
  });

  if (outcome.status === "pending" && !data.linkedin_url && data.directory_type !== "startuper") {
    // All Tier 2 manual-review claims (webmail, unlisted org, individual angel/mentor) require LinkedIn text URL.
    return json({ error: "linkedin_required" }, 400);
  }
  if (outcome.status === "disputed" && (!data.dispute_reason || data.dispute_reason.trim().length < 10)) {
    return json({ error: "invalid" }, 400);
  }

  const claimId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  let finalStatus = outcome.status;
  let finalMethod = outcome.verificationMethod;
  const canonicalWebsite =
    outcome.verificationMethod === "domain_match"
      ? (listedEntity?.website ?? data.website_url ?? null)
      : (data.website_url ?? listedEntity?.website ?? null);
  const disputeReason = finalStatus === "disputed" ? (data.dispute_reason ?? "Competing ownership claim") : null;

  const insertClaim = async (status: string, method: string, verifiedAt: string | null, reason: string | null) => {
    const stmts: D1PreparedStatement[] = [
      env.DB.prepare(
        `INSERT INTO profile_claims
           (id, member_id, directory_type, entity_kind, target_id, display_name, website_url, linkedin_url, role_title,
            status, verification_method, cert_version, attested_at, verified_at, dispute_reason, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        claimId,
        member.id,
        data.directory_type,
        data.entity_kind,
        targetId,
        data.display_name,
        canonicalWebsite,
        data.linkedin_url ?? null,
        data.role_title,
        status,
        method,
        CLAIM_CERT_VERSION,
        nowIso,
        verifiedAt,
        reason,
        nowIso,
        nowIso,
      ),
    ];
    if (status === "verified") {
      stmts.push(
        env.DB.prepare(
          "INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, 'claim_profile', ?)",
        ).bind(member.id, nowIso),
      );
    }
    await env.DB.batch(stmts);
  };

  try {
    await insertClaim(finalStatus, finalMethod, finalStatus === "verified" ? nowIso : null, disputeReason);
  } catch (err) {
    const msg = errText(err);
    if (/UNIQUE constraint/i.test(msg) && finalStatus === "verified" && data.directory_type !== "startuper" && targetId) {
      // TOCTOU race guard: another member verified this target concurrently.
      // Downgrade to disputed without overwriting the verified steward.
      const racedWinner = await env.DB.prepare(
        `SELECT 1 AS hit FROM profile_claims
         WHERE directory_type = ? AND entity_kind = ? AND target_id = ? AND status = 'verified' AND member_id != ?
         LIMIT 1`,
      )
        .bind(data.directory_type, data.entity_kind, targetId, member.id)
        .first<{ hit: number }>();
      if (racedWinner) {
        finalStatus = "disputed";
        finalMethod = "dispute_review";
        try {
          await insertClaim(
            finalStatus,
            finalMethod,
            null,
            data.dispute_reason ?? "Competing concurrent ownership claim",
          );
        } catch (retryErr) {
          if (/UNIQUE constraint/i.test(errText(retryErr))) {
            return json({ error: "conflict" }, 409);
          }
          console.error("profile claim dispute fallback failed:", errText(retryErr));
          return json({ error: "unavailable" }, 503);
        }
      } else {
        return json({ error: "conflict" }, 409);
      }
    } else if (/UNIQUE constraint/i.test(msg)) {
      return json({ error: "conflict" }, 409);
    } else {
      console.error("profile claim insert failed:", msg);
      return json({ error: "unavailable" }, 503);
    }
  }

  if (finalStatus === "pending" || finalStatus === "disputed") {
    const noticeTarget = data.directory_type === "startuper" ? "personal-profile" : (targetId ?? "unlisted");
    await notify(
      env.FORM_EMAIL,
      finalStatus === "disputed"
        ? `Disputed profile claim: ${data.directory_type}`
        : `Pending profile claim: ${data.directory_type}`,
      [
        `A ${finalStatus} profile claim is waiting in D1.`,
        "",
        `Directory: ${data.directory_type}`,
        `Entity kind: ${data.entity_kind}`,
        `Target: ${noticeTarget}`,
        `Row: profile_claims.id = ${claimId}`,
        "",
        "No claimant email, name, or LinkedIn URL is included in this notice.",
      ].join("\n"),
    );
  }

  const created = await env.DB.prepare("SELECT * FROM profile_claims WHERE id = ?")
    .bind(claimId)
    .first<ProfileClaimRow>();

  return json(
    {
      ok: true,
      claim: created ? formatPublicClaim(created) : null,
      status: finalStatus,
      verification_method: finalMethod,
    },
    finalStatus === "verified" ? 201 : 202,
  );
}
