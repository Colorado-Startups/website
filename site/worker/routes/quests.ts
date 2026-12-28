// GET /api/quests/list and POST /api/quests/complete: reads and idempotently
// records community quest completion for the authenticated member.

import * as z from "zod";

import { getQuestById } from "../../src/lib/community/quests-catalog";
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

export async function handleList(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }

  const rows = await env.DB.prepare(
    "SELECT quest_id, completed_at FROM member_quests WHERE member_id = ?",
  )
    .bind(member.id)
    .all<{ quest_id: string; completed_at: string }>();

  const completedMap = new Map<string, string>();
  for (const row of rows.results ?? []) {
    completedMap.set(row.quest_id, row.completed_at);
  }

  // Idempotent read-side backfill for pre-existing verified / onboarded members.
  const backfills: D1PreparedStatement[] = [];
  if (member.email_verified_at !== null && !completedMap.has("join_community")) {
    const joinedAt = member.email_verified_at;
    completedMap.set("join_community", joinedAt);
    backfills.push(
      env.DB.prepare(
        "INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, 'join_community', ?)",
      ).bind(member.id, joinedAt),
    );
  }
  const hasOnboardingProfile = Boolean(
    member.email_verified_at !== null &&
      member.display_name?.trim() &&
      member.region?.trim() &&
      member.role?.trim(),
  );
  if (hasOnboardingProfile && !completedMap.has("complete_profile")) {
    const onboardedAt = member.updated_at || new Date().toISOString();
    completedMap.set("complete_profile", onboardedAt);
    backfills.push(
      env.DB.prepare(
        "INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, 'complete_profile', ?)",
      ).bind(member.id, onboardedAt),
    );
  }
  if (backfills.length > 0) {
    await env.DB.batch(backfills);
  }

  const quests = VALID_QUEST_IDS.map((questId) => ({
    quest_id: questId,
    completed: completedMap.has(questId),
    completed_at: completedMap.get(questId) ?? null,
  }));

  return json(
    {
      quests,
      completed_count: completedMap.size,
      total_count: VALID_QUEST_IDS.length,
    },
    200,
  );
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
  if (!parsed.success || !isValidQuestId(parsed.data.quest_id)) {
    return json({ error: "invalid_quest" }, 400);
  }

  const questId = parsed.data.quest_id;
  if (getQuestById(questId)?.verification === "server_action") {
    return json({ error: "server_action_required" }, 403);
  }
  const nowIso = new Date().toISOString();
  const res = await env.DB.prepare(
    "INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, ?, ?)",
  )
    .bind(member.id, questId, nowIso)
    .run();

  const alreadyCompleted = (res.meta.changes ?? 0) === 0;
  let completedAt = nowIso;
  if (alreadyCompleted) {
    const existing = await env.DB.prepare(
      "SELECT completed_at FROM member_quests WHERE member_id = ? AND quest_id = ?",
    )
      .bind(member.id, questId)
      .first<{ completed_at: string }>();
    completedAt = existing?.completed_at ?? nowIso;
  }

  return json(
    {
      ok: true,
      quest_id: questId,
      already_completed: alreadyCompleted,
      completed_at: completedAt,
    },
    200,
  );
}
