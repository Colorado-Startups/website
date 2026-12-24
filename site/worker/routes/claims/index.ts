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
      await env.DB.prepare(
        "UPDATE profile_claims SET status = 'revoked', updated_at = ? WHERE id = ? AND member_id = ?",
      )
        .bind(nowIso, existing.id, member.id)
        .run();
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

    await notify(
      env.FORM_EMAIL,
      `Profile edit request: ${existing.directory_type}`,
      [
        "A verified steward submitted a profile edit request.",
        "",
        `Directory: ${existing.directory_type}`,
        `Target: ${existing.target_id ?? "unlisted"}`,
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
    openData && targetId ? findListedEntity(openData, data.directory_type, targetId) : null;

  const existingVerifiedByOther =
    data.directory_type !== "startuper" && targetId
      ? (await env.DB.prepare(
          `SELECT 1 AS hit FROM profile_claims
           WHERE directory_type = ? AND target_id = ? AND status = 'verified' AND member_id != ?
           LIMIT 1`,
        )
          .bind(data.directory_type, targetId, member.id)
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

  const claimId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const verifiedAt = outcome.status === "verified" ? nowIso : null;
  const disputeReason = outcome.status === "disputed" ? (data.dispute_reason ?? "Competing ownership claim") : null;

  try {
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
        data.website_url ?? listedEntity?.website ?? null,
        data.linkedin_url ?? null,
        data.role_title,
        outcome.status,
        outcome.verificationMethod,
        CLAIM_CERT_VERSION,
        nowIso,
        verifiedAt,
        disputeReason,
        nowIso,
        nowIso,
      ),
      env.DB.prepare(
        "INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, 'claim_profile', ?)",
      ).bind(member.id, nowIso),
    ];

    await env.DB.batch(stmts);
  } catch (err) {
    if (/UNIQUE constraint/i.test(errText(err))) {
      return json({ error: "conflict" }, 409);
    }
    console.error("profile claim insert failed:", errText(err));
    return json({ error: "unavailable" }, 503);
  }

  if (outcome.status === "pending" || outcome.status === "disputed") {
    await notify(
      env.FORM_EMAIL,
      outcome.status === "disputed"
        ? `Disputed profile claim: ${data.directory_type}`
        : `Pending profile claim: ${data.directory_type}`,
      [
        `A ${outcome.status} profile claim is waiting in D1.`,
        "",
        `Directory: ${data.directory_type}`,
        `Entity kind: ${data.entity_kind}`,
        `Target: ${targetId ?? "unlisted"}`,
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
      status: outcome.status,
      verification_method: outcome.verificationMethod,
    },
    outcome.status === "verified" ? 201 : 202,
  );
}
