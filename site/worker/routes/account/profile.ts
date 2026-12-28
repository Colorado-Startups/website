// GET/PATCH /api/account/profile: reads or updates the authenticated member's
// profile fields. User-supplied URLs (website_url, linkedin_url) are validated
// syntactically and stored as text only; this server never fetches them.

import { REGION_IDS } from "@cs/shared";
import * as z from "zod";

import {
  checkSameOriginCsrf,
  isSafeHttpUrl,
  readJsonCapped,
  readSessionMember,
  type MemberRow,
} from "../../lib/auth";
import { FIELD_LIMITS } from "../../lib/config";
import { json } from "../../lib/forms";
import { isRateLimited, webKey } from "../../lib/ratelimit";
import { singleLine } from "../../lib/validate";

const ROUTE_PATH = "/api/account/profile";
const COLORADO_REGION_SET: ReadonlySet<string> = new Set(REGION_IDS);

const ProfilePatchSchema = z.object({
  display_name: z.string().max(FIELD_LIMITS.name).nullable().optional(),
  company: z.string().max(FIELD_LIMITS.name).nullable().optional(),
  role: z.string().max(FIELD_LIMITS.name).nullable().optional(),
  region: z.string().max(80).nullable().optional(),
  bio: z.string().max(500).nullable().optional(),
  website_url: z.string().max(FIELD_LIMITS.url).nullable().optional(),
  linkedin_url: z.string().max(FIELD_LIMITS.url).nullable().optional(),
});

function formatProfile(row: MemberRow) {
  return {
    id: row.id,
    email: row.email,
    display_name: row.display_name,
    company: row.company,
    role: row.role,
    region: row.region,
    bio: row.bio,
    website_url: row.website_url,
    linkedin_url: row.linkedin_url,
    email_verified: row.email_verified_at !== null,
    email_verified_at: row.email_verified_at,
  };
}

function cleanSingle(val: string | null): string | null {
  if (val === null) return null;
  const trimmed = singleLine(val);
  return trimmed.length > 0 ? trimmed : null;
}

function cleanUrl(val: string | null): { ok: true; value: string | null } | { ok: false } {
  if (val === null) return { ok: true, value: null };
  const trimmed = singleLine(val);
  if (!trimmed) return { ok: true, value: null };
  if (!isSafeHttpUrl(trimmed)) return { ok: false };
  return { ok: true, value: trimmed };
}

export async function handle(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }

  if (request.method === "GET") {
    return json({ profile: formatProfile(member) }, 200);
  }

  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = ProfilePatchSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const data = parsed.data;
  let websiteUrl = member.website_url;
  if (data.website_url !== undefined) {
    const res = cleanUrl(data.website_url);
    if (!res.ok) return json({ error: "invalid" }, 400);
    websiteUrl = res.value;
  }

  let linkedinUrl = member.linkedin_url;
  if (data.linkedin_url !== undefined) {
    const res = cleanUrl(data.linkedin_url);
    if (!res.ok) return json({ error: "invalid" }, 400);
    linkedinUrl = res.value;
  }

  const displayName = data.display_name !== undefined ? cleanSingle(data.display_name) : member.display_name;
  const company = data.company !== undefined ? cleanSingle(data.company) : member.company;
  const role = data.role !== undefined ? cleanSingle(data.role) : member.role;
  const region = data.region !== undefined ? cleanSingle(data.region) : member.region;
  const bio =
    data.bio !== undefined
      ? data.bio === null
        ? null
        : data.bio.trim().slice(0, 500) || null
      : member.bio;
  const nowIso = new Date().toISOString();

  await env.DB.prepare(
    `UPDATE community_members
     SET display_name = ?, company = ?, role = ?, region = ?, bio = ?, website_url = ?, linkedin_url = ?, updated_at = ?
     WHERE id = ?`,
  )
    .bind(displayName, company, role, region, bio, websiteUrl, linkedinUrl, nowIso, member.id)
    .run();

  const updated = await env.DB.prepare("SELECT * FROM community_members WHERE id = ?")
    .bind(member.id)
    .first<MemberRow>();
  const finalMember = updated ?? member;

  if (
    finalMember.email_verified_at !== null &&
    Boolean(finalMember.display_name?.trim() && finalMember.region?.trim() && finalMember.role?.trim())
  ) {
    try {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at)
         VALUES (?, 'complete_profile', ?)`,
      )
        .bind(finalMember.id, nowIso)
        .run();
    } catch (err) {
      console.error("profile quest completion failed:", err instanceof Error ? err.message : err);
    }
  }

  if (finalMember.region && COLORADO_REGION_SET.has(finalMember.region)) {
    try {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at)
         VALUES (?, 'explore_regions', ?)`,
      )
        .bind(finalMember.id, nowIso)
        .run();
    } catch (err) {
      console.error("profile region quest completion failed:", err instanceof Error ? err.message : err);
    }
  }

  return json({ ok: true, profile: formatProfile(finalMember) }, 200);
}
