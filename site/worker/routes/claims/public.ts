// GET /api/claims/verified: PII-free public list of verified claims across
// directories so leaderboard pages can show "Certified & Claimed" badges.
// Strictly never exposes emails, member IDs, LinkedIn URLs, or personal data.

import { CLAIM_DIRECTORY_TYPES, type ClaimDirectoryType } from "@cs/shared";

import { json } from "../../lib/forms";

const ALLOWED_TYPES = new Set<string>(CLAIM_DIRECTORY_TYPES);

export async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const typeParam = url.searchParams.get("directory_type");

  let rows: D1Result<{
    directory_type: string;
    entity_kind: string;
    target_id: string;
    verified_at: string | null;
  }>;

  if (typeParam) {
    if (!ALLOWED_TYPES.has(typeParam)) {
      return json({ error: "invalid" }, 400);
    }
    if ((typeParam as ClaimDirectoryType) === "startuper") {
      // Personal startuper IDs are internal member UUIDs; never list them publicly.
      return json({ verified_claims: [] }, 200, { "Cache-Control": "public, max-age=60" });
    }
    rows = await env.DB.prepare(
      `SELECT directory_type, entity_kind, target_id, verified_at
       FROM profile_claims
       WHERE status = 'verified' AND target_id IS NOT NULL AND directory_type = ?
       ORDER BY directory_type ASC, entity_kind ASC, target_id ASC`,
    )
      .bind(typeParam)
      .all();
  } else {
    rows = await env.DB.prepare(
      `SELECT directory_type, entity_kind, target_id, verified_at
       FROM profile_claims
       WHERE status = 'verified' AND target_id IS NOT NULL AND directory_type != 'startuper'
       ORDER BY directory_type ASC, entity_kind ASC, target_id ASC`,
    ).all();
  }

  return json(
    {
      verified_claims: (rows.results ?? []).map((r) => ({
        directory_type: r.directory_type,
        entity_kind: r.entity_kind,
        target_id: r.target_id,
        verified: true,
        claimed_at: r.verified_at,
      })),
    },
    200,
    { "Cache-Control": "public, max-age=60" },
  );
}
