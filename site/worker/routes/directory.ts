// GET /api/directory: opt-in Startupers Directory API for signed-in,
// email-verified community members only.
//
// Privacy invariants (Colorado Privacy Act aligned):
// - 401 for guests; 403 for members whose email is not yet verified.
// - Returns ONLY rows where profile_visibility = 'community' AND
//   email_verified_at IS NOT NULL.
// - NEVER selects or returns email, password_hash, resend_contact_id, or any
//   'private' member row.

import { CLAIM_DIRECTORY_TYPES, type ClaimDirectoryType } from "@cs/shared";

import { readSessionMember } from "../lib/auth";
import { json } from "../lib/forms";

const ALLOWED_BADGES = new Set<string>(CLAIM_DIRECTORY_TYPES);

interface DirectoryMemberRow {
  id: string;
  display_name: string | null;
  company: string | null;
  role: string | null;
  region: string | null;
  bio: string | null;
  website_url: string | null;
  linkedin_url: string | null;
  created_at: string;
}

interface VerifiedBadgeRow {
  member_id: string;
  directory_type: ClaimDirectoryType;
  entity_kind: string;
  target_id: string | null;
  display_name: string;
  verified_at: string | null;
}

export async function handle(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }
  if (!member.email_verified_at) {
    return json({ error: "verification_required" }, 403);
  }

  const url = new URL(request.url);
  const regionFilter = (url.searchParams.get("region") ?? "").trim().slice(0, 80);
  const roleFilter = (url.searchParams.get("role") ?? "").trim().toLowerCase().slice(0, 60);
  const badgeFilter = (url.searchParams.get("badge") ?? "").trim().slice(0, 40);
  const qFilter = (url.searchParams.get("q") ?? "").trim().toLowerCase().slice(0, 120);

  if (badgeFilter && badgeFilter !== "all" && !ALLOWED_BADGES.has(badgeFilter)) {
    return json({ error: "invalid" }, 400);
  }

  const conditions: string[] = [
    "mp.profile_visibility = 'community'",
    "cm.email_verified_at IS NOT NULL",
  ];
  const binds: string[] = [];

  if (regionFilter && regionFilter !== "all") {
    conditions.push("cm.region = ?");
    binds.push(regionFilter);
  }
  if (roleFilter && roleFilter !== "all") {
    if (roleFilter === "investor-active" || roleFilter === "investor-interested" || roleFilter === "investor") {
      conditions.push("LOWER(COALESCE(cm.role, '')) IN ('investor-active', 'investor-interested', 'investor')");
    } else {
      conditions.push("LOWER(COALESCE(cm.role, '')) = ?");
      binds.push(roleFilter);
    }
  }

  const sql = `
    SELECT cm.id, cm.display_name, cm.company, cm.role, cm.region, cm.bio, cm.website_url, cm.linkedin_url, cm.created_at
    FROM community_members cm
    INNER JOIN member_preferences mp ON mp.member_id = cm.id
    WHERE ${conditions.join(" AND ")}
    ORDER BY LOWER(COALESCE(cm.display_name, '')) ASC, cm.created_at ASC
    LIMIT 500
  `;

  const membersRes = await env.DB.prepare(sql).bind(...binds).all<DirectoryMemberRow>();
  const rows = membersRes.results ?? [];

  const badgeRes = await env.DB.prepare(
    `SELECT pc.member_id, pc.directory_type, pc.entity_kind, pc.target_id, pc.display_name, pc.verified_at
     FROM profile_claims pc
     INNER JOIN community_members cm ON cm.id = pc.member_id
     INNER JOIN member_preferences mp ON mp.member_id = cm.id
     WHERE pc.status = 'verified'
       AND mp.profile_visibility = 'community'
       AND cm.email_verified_at IS NOT NULL
     ORDER BY pc.verified_at ASC`,
  ).all<VerifiedBadgeRow>();

  const badgesByMember = new Map<
    string,
    Array<{
      directory_type: ClaimDirectoryType;
      entity_kind: string;
      target_id: string | null;
      display_name: string;
      verified_at: string | null;
    }>
  >();

  for (const b of badgeRes.results ?? []) {
    const list = badgesByMember.get(b.member_id) ?? [];
    list.push({
      directory_type: b.directory_type,
      entity_kind: b.entity_kind,
      target_id: b.directory_type === "startuper" ? null : b.target_id,
      display_name: b.display_name,
      verified_at: b.verified_at,
    });
    badgesByMember.set(b.member_id, list);
  }

  const members = rows
    .map((m) => {
      const badges = badgesByMember.get(m.id) ?? [];
      return {
        display_name: m.display_name?.trim() || "Colorado Community Member",
        company: m.company ?? null,
        role: m.role ?? null,
        region: m.region ?? null,
        bio: m.bio ?? null,
        website_url: m.website_url ?? null,
        linkedin_url: m.linkedin_url ?? null,
        joined_at: m.created_at,
        badges,
      };
    })
    .filter((entry) => {
      if (badgeFilter && badgeFilter !== "all") {
        if (!entry.badges.some((b) => b.directory_type === badgeFilter)) return false;
      }
      if (qFilter) {
        const haystack = [
          entry.display_name,
          entry.company ?? "",
          entry.role ?? "",
          entry.bio ?? "",
          ...entry.badges.map((b) => `${b.directory_type} ${b.display_name}`),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(qFilter)) return false;
      }
      return true;
    });

  return json(
    {
      count: members.length,
      members,
    },
    200,
    { "Cache-Control": "private, no-store" },
  );
}
