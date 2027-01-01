// GET /api/quests/list and POST /api/quests/complete: reads and idempotently
// records community quest completion for the authenticated member.
// Exports reusable D1 helpers shared with AI Desktop pairing/OAuth routes and
// authenticated MCP member tools.

import * as z from "zod";

import { getQuestById } from "../../src/lib/community/quests-catalog";
import {
  checkSameOriginCsrf,
  isValidQuestId,
  readJsonCapped,
  readSessionMember,
  SESSION_COOKIE_NAME,
  VALID_QUEST_IDS,
} from "../lib/auth";
import { errText } from "../lib/errors";
import { json } from "../lib/forms";
import { isRateLimited, webKey } from "../lib/ratelimit";
import { forwardServerEvent } from "./e";

const COMPLETE_PATH = "/api/quests/complete";
const SESSION_COOKIE_RE = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE_NAME}=[^;\\s]`);

const CompleteQuestSchema = z.object({
  quest_id: z.string().min(1).max(64),
});

export interface MemberQuestRow {
  quest_id: string;
  completed: boolean;
  completed_at: string | null;
}

export interface MemberQuestsList {
  quests: MemberQuestRow[];
  completed_count: number;
  total_count: number;
}

export interface QuestMemberHint {
  email_verified_at: string | null;
  display_name: string | null;
  region: string | null;
  role: string | null;
  updated_at: string | null;
}

export type CompleteQuestResult =
  | {
      ok: true;
      quest_id: string;
      already_completed: boolean;
      completed_at: string;
    }
  | { ok: false; error: "invalid_quest" | "server_action_required" };

export interface QuestTelemetry {
  request: Request;
  env: Env;
  ctx?: ExecutionContext;
  where: string;
}

/** Idempotently records completion of a server-verified quest. */
export async function recordVerifiedQuest(
  db: D1Database,
  memberId: string,
  questId: string,
  completedAt: string = new Date().toISOString(),
  telemetry?: QuestTelemetry,
): Promise<boolean> {
  if (!isValidQuestId(questId)) return false;
  const res = await db
    .prepare(
      "INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, ?, ?)",
    )
    .bind(memberId, questId, completedAt)
    .run();
  const inserted = (res.meta.changes ?? 0) > 0;
  if (inserted && telemetry) {
    forwardServerEvent(telemetry.request, telemetry.env, telemetry.ctx, "quest_complete", {
      where: telemetry.where,
      quest: questId,
    });
  }
  return inserted;
}

/**
 * Records a server-verified quest for the request's signed-in member.
 * Performs 0 D1 reads when the session cookie is absent so anonymous traffic
 * stays zero-cost. Errors are logged and swallowed so public actions never fail.
 */
export async function recordVerifiedQuestFromSession(
  request: Request,
  db: D1Database,
  questId: string,
  completedAt: string = new Date().toISOString(),
  telemetry?: QuestTelemetry,
): Promise<boolean> {
  if (!isValidQuestId(questId)) return false;
  const cookieHeader = request.headers.get("Cookie");
  if (!cookieHeader || !SESSION_COOKIE_RE.test(cookieHeader)) {
    return false;
  }
  try {
    const member = await readSessionMember(db, request);
    if (!member) return false;
    await recordVerifiedQuest(db, member.id, questId, completedAt, telemetry);
    return true;
  } catch (err) {
    console.error(`quest verification failed (${questId}):`, errText(err));
    return false;
  }
}

/** Idempotently records completion of the connect_mcp quest. */
export async function recordConnectMcpQuest(
  db: D1Database,
  memberId: string,
  completedAt: string = new Date().toISOString(),
): Promise<void> {
  await recordVerifiedQuest(db, memberId, "connect_mcp", completedAt);
}

/**
 * Lists all valid quests and completion timestamps for a member.
 * Idempotently backfills:
 *   - `join_community` for verified members
 *   - `complete_profile` for verified members with display_name, region, and role
 *   - `connect_mcp` for members with an active (non-revoked, non-expired) `ai_client_grants` row
 *   - `join_linkedin_group` for members with a linked LinkedIn OAuth identity
 */
export async function listMemberQuests(
  db: D1Database,
  memberId: string,
  now: Date = new Date(),
  memberHint?: QuestMemberHint,
): Promise<MemberQuestsList> {
  const rows = await db
    .prepare("SELECT quest_id, completed_at FROM member_quests WHERE member_id = ?")
    .bind(memberId)
    .all<{ quest_id: string; completed_at: string }>();

  const completedMap = new Map<string, string>();
  for (const row of rows.results ?? []) {
    completedMap.set(row.quest_id, row.completed_at);
  }

  const nowIso = now.toISOString();
  const backfills: D1PreparedStatement[] = [];

  if (!completedMap.has("join_community") || !completedMap.has("complete_profile")) {
    const member =
      memberHint ??
      (await db
        .prepare(
          "SELECT email_verified_at, display_name, region, role, updated_at FROM community_members WHERE id = ?",
        )
        .bind(memberId)
        .first<QuestMemberHint>());

    if (member) {
      if (member.email_verified_at !== null && !completedMap.has("join_community")) {
        const joinedAt = member.email_verified_at;
        completedMap.set("join_community", joinedAt);
        backfills.push(
          db
            .prepare(
              "INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, 'join_community', ?)",
            )
            .bind(memberId, joinedAt),
        );
      }

      const hasOnboardingProfile = Boolean(
        member.email_verified_at !== null &&
          member.display_name?.trim() &&
          member.region?.trim() &&
          member.role?.trim(),
      );
      if (hasOnboardingProfile && !completedMap.has("complete_profile")) {
        const onboardedAt = member.updated_at || nowIso;
        completedMap.set("complete_profile", onboardedAt);
        backfills.push(
          db
            .prepare(
              "INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, 'complete_profile', ?)",
            )
            .bind(memberId, onboardedAt),
        );
      }
    }
  }

  if (!completedMap.has("connect_mcp")) {
    const activeGrant = await db
      .prepare(
        `SELECT created_at FROM ai_client_grants
         WHERE member_id = ?
           AND revoked_at IS NULL
           AND (access_expires_at > ? OR (refresh_expires_at IS NOT NULL AND refresh_expires_at > ?))
         ORDER BY created_at ASC
         LIMIT 1`,
      )
      .bind(memberId, nowIso, nowIso)
      .first<{ created_at: string }>();

    if (activeGrant) {
      const backfillAt = activeGrant.created_at || nowIso;
      completedMap.set("connect_mcp", backfillAt);
      backfills.push(
        db
          .prepare(
            "INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, 'connect_mcp', ?)",
          )
          .bind(memberId, backfillAt),
      );
    }
  }

  if (!completedMap.has("join_linkedin_group")) {
    const linkedinIdentity = await db
      .prepare(
        `SELECT created_at FROM member_oauth_identities
         WHERE member_id = ? AND provider = 'linkedin'
         ORDER BY created_at ASC
         LIMIT 1`,
      )
      .bind(memberId)
      .first<{ created_at: string }>();

    if (linkedinIdentity) {
      const linkedAt = linkedinIdentity.created_at || nowIso;
      completedMap.set("join_linkedin_group", linkedAt);
      backfills.push(
        db
          .prepare(
            "INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, 'join_linkedin_group', ?)",
          )
          .bind(memberId, linkedAt),
      );
    }
  }

  if (backfills.length > 0) {
    await db.batch(backfills);
  }

  const quests = VALID_QUEST_IDS.map((questId) => ({
    quest_id: questId,
    completed: completedMap.has(questId),
    completed_at: completedMap.get(questId) ?? null,
  }));

  return {
    quests,
    completed_count: completedMap.size,
    total_count: VALID_QUEST_IDS.length,
  };
}

/** Rejects manual quest completion; all quests require verified server actions. */
export async function completeMemberQuest(
  db: D1Database,
  memberId: string,
  questId: string,
  nowIso: string = new Date().toISOString(),
): Promise<CompleteQuestResult> {
  if (!isValidQuestId(questId)) {
    return { ok: false, error: "invalid_quest" };
  }
  if (getQuestById(questId)?.verification === "server_action") {
    return { ok: false, error: "server_action_required" };
  }

  const res = await db
    .prepare("INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, ?, ?)")
    .bind(memberId, questId, nowIso)
    .run();

  const alreadyCompleted = (res.meta.changes ?? 0) === 0;
  let completedAt = nowIso;
  if (alreadyCompleted) {
    const existing = await db
      .prepare("SELECT completed_at FROM member_quests WHERE member_id = ? AND quest_id = ?")
      .bind(memberId, questId)
      .first<{ completed_at: string }>();
    completedAt = existing?.completed_at ?? nowIso;
  }

  return {
    ok: true,
    quest_id: questId,
    already_completed: alreadyCompleted,
    completed_at: completedAt,
  };
}

export async function handleList(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }

  const result = await listMemberQuests(env.DB, member.id, new Date(), {
    email_verified_at: member.email_verified_at,
    display_name: member.display_name,
    region: member.region,
    role: member.role,
    updated_at: member.updated_at,
  });
  return json(result, 200);
}

export async function handleComplete(request: Request, env: Env): Promise<Response> {
  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, COMPLETE_PATH))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = CompleteQuestSchema.safeParse(body.data);
  if (!parsed.success) {
    return json({ error: "invalid_quest" }, 400);
  }

  const result = await completeMemberQuest(env.DB, member.id, parsed.data.quest_id);
  if (!result.ok) {
    return json({ error: result.error }, result.error === "server_action_required" ? 403 : 400);
  }

  return json(result, 200);
}
