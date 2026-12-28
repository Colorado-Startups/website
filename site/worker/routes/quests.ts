// GET /api/quests/list and POST /api/quests/complete: reads and idempotently
// records community quest completion for the authenticated member.
// Exports reusable D1 helpers shared with AI Desktop pairing/OAuth routes and
// authenticated MCP member tools.

import * as z from "zod";

import {
  checkSameOriginCsrf,
  isValidQuestId,
  readJsonCapped,
  readSessionMember,
  VALID_QUEST_IDS,
} from "../lib/auth";
import { json } from "../lib/forms";
import { isRateLimited, webKey } from "../lib/ratelimit";

const COMPLETE_PATH = "/api/quests/complete";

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

export type CompleteQuestResult =
  | {
      ok: true;
      quest_id: string;
      already_completed: boolean;
      completed_at: string;
    }
  | { ok: false; error: "invalid_quest" };

/** Idempotently records completion of the connect_mcp quest. */
export async function recordConnectMcpQuest(
  db: D1Database,
  memberId: string,
  completedAt: string = new Date().toISOString(),
): Promise<void> {
  await db
    .prepare(
      "INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, 'connect_mcp', ?)",
    )
    .bind(memberId, completedAt)
    .run();
}

/**
 * Lists all valid quests and completion timestamps for a member. If
 * `connect_mcp` is not yet recorded, backfills it idempotently when the member
 * holds at least one active (non-revoked, non-expired) `ai_client_grants` row.
 */
export async function listMemberQuests(
  db: D1Database,
  memberId: string,
  now: Date = new Date(),
): Promise<MemberQuestsList> {
  const rows = await db
    .prepare("SELECT quest_id, completed_at FROM member_quests WHERE member_id = ?")
    .bind(memberId)
    .all<{ quest_id: string; completed_at: string }>();

  const completedMap = new Map<string, string>();
  for (const row of rows.results ?? []) {
    completedMap.set(row.quest_id, row.completed_at);
  }

  if (!completedMap.has("connect_mcp")) {
    const nowIso = now.toISOString();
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
      await recordConnectMcpQuest(db, memberId, backfillAt);
      completedMap.set("connect_mcp", backfillAt);
    }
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

/** Validates and idempotently records completion of a single quest. */
export async function completeMemberQuest(
  db: D1Database,
  memberId: string,
  questId: string,
  nowIso: string = new Date().toISOString(),
): Promise<CompleteQuestResult> {
  if (!isValidQuestId(questId)) {
    return { ok: false, error: "invalid_quest" };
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

  const result = await listMemberQuests(env.DB, member.id);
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
    return json({ error: result.error }, 400);
  }

  return json(result, 200);
}
