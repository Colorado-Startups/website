// POST /api/fan-rate: account-gated ratings for email-verified community
// members only. Each account holds at most one active rating per entity across
// email changes and editions, adopting any matching legacy email-hash row.
// GET /api/fan-rate/mine: returns the signed-in verified member's existing
// rating for a given target_type and target_id without exposing internal hashes.

import {
  FAN_RATING_TARGET_TYPES,
  type FanRatingTargetType,
  SlugSchema,
} from "@cs/shared";

import {
  FAN_RATE_FIELDS,
  FAN_RATE_STARTUP_PATH,
  fanRatePathFor,
  FAN_RATINGS_EDITION,
  parseFanRatingForm,
} from "../../src/lib/leaderboard/fan-rating";
import {
  checkSameOriginCsrf,
  normalizeEmail,
  type QuestId,
  readSessionMember,
  sha256Hex,
} from "../lib/auth";
import {
  honeypotTripped,
  json,
  readFormCapped,
  redirect,
  submittedTooFast,
  turnstileError,
} from "../lib/forms";
import { parseCriterionScores } from "../lib/investor-ratings";
import { isRateLimited, webKey } from "../lib/ratelimit";

const ROUTE_PATH = "/api/fan-rate";

export const KARMA_QUEST_BY_TARGET: Readonly<Record<FanRatingTargetType, QuestId>> = {
  startup: "karma_startups",
  investor: "karma_investors",
  "angel-investor": "karma_angel_investors",
  sponsor: "karma_sponsors",
  mentor: "karma_mentors",
  "economic-development": "karma_economic_development",
  contributor: "karma_contributors",
};

function thanksPath(targetType: unknown): string {
  return `${fanRatePathFor(targetType)}thanks/`;
}

interface MineRatingRow {
  edition: string;
  target_type: FanRatingTargetType;
  target_id: string;
  scores_json: string;
  weighted_score: number;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export async function handleMine(request: Request, env: Env): Promise<Response> {
  const varyHeaders = { Vary: "Cookie" };
  const sessionMember = await readSessionMember(env.DB, request);
  if (!sessionMember) {
    return json({ error: "auth_required" }, 401, varyHeaders);
  }
  if (sessionMember.email_verified_at === null) {
    return json({ error: "verification_required" }, 403, varyHeaders);
  }

  const url = new URL(request.url);
  const targetTypeRaw = url.searchParams.get("target_type")?.trim() ?? "";
  const targetIdRaw = url.searchParams.get("target_id")?.trim() ?? "";
  if (!(FAN_RATING_TARGET_TYPES as readonly string[]).includes(targetTypeRaw)) {
    return json({ error: "invalid" }, 400, varyHeaders);
  }
  const targetIdParsed = SlugSchema.safeParse(targetIdRaw);
  if (!targetIdParsed.success) {
    return json({ error: "invalid" }, 400, varyHeaders);
  }
  const targetType = targetTypeRaw as FanRatingTargetType;
  const targetId = targetIdParsed.data;

  const raterHash = env.ANON_ID_SALT
    ? await sha256Hex(`${env.ANON_ID_SALT}:${normalizeEmail(sessionMember.email)}`)
    : null;

  const row = raterHash
    ? await env.DB.prepare(
        `SELECT edition, target_type, target_id, scores_json, weighted_score, note, created_at, updated_at
         FROM fan_ratings
         WHERE target_type = ? AND target_id = ? AND (member_id = ? OR (member_id IS NULL AND rater_hash = ?))
         ORDER BY CASE WHEN member_id = ? THEN 0 ELSE 1 END, updated_at DESC, id DESC
         LIMIT 1`,
      )
        .bind(targetType, targetId, sessionMember.id, raterHash, sessionMember.id)
        .first<MineRatingRow>()
    : await env.DB.prepare(
        `SELECT edition, target_type, target_id, scores_json, weighted_score, note, created_at, updated_at
         FROM fan_ratings
         WHERE target_type = ? AND target_id = ? AND member_id = ?
         ORDER BY updated_at DESC, id DESC
         LIMIT 1`,
      )
        .bind(targetType, targetId, sessionMember.id)
        .first<MineRatingRow>();

  if (!row) {
    return json({ rating: null }, 200, varyHeaders);
  }

  return json(
    {
      rating: {
        edition: row.edition,
        target_type: row.target_type,
        target_id: row.target_id,
        scores: parseCriterionScores(row.scores_json, targetType),
        weighted_score: row.weighted_score,
        note: row.note,
        created_at: row.created_at,
        updated_at: row.updated_at,
      },
    },
    200,
    varyHeaders,
  );
}

export async function handle(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }

  const url = new URL(request.url);
  if (await isRateLimited(env.FORM_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return redirect(url, FAN_RATE_STARTUP_PATH, "ratelimit");
  }

  const sessionMember = await readSessionMember(env.DB, request);
  if (!sessionMember) {
    return json({ error: "auth_required" }, 401);
  }
  if (sessionMember.email_verified_at === null) {
    return json({ error: "verification_required" }, 403);
  }

  if (await isRateLimited(env.FORM_RATE_LIMIT, `member:${sessionMember.id}:${ROUTE_PATH}`)) {
    return redirect(url, FAN_RATE_STARTUP_PATH, "ratelimit");
  }

  const form = await readFormCapped(request);
  if (!form) {
    return redirect(url, FAN_RATE_STARTUP_PATH, "invalid");
  }
  const returnTo = fanRatePathFor(form.get(FAN_RATE_FIELDS.targetType));
  if (honeypotTripped(form)) {
    return redirect(url, thanksPath(form.get(FAN_RATE_FIELDS.targetType)));
  }
  if (submittedTooFast(form)) {
    return redirect(url, returnTo, "verification");
  }

  const parsed = parseFanRatingForm(form, { requireEmail: false });
  if (!parsed.ok) {
    console.log(`fan-rate: invalid fields ${parsed.fields.join(",")}`);
    return redirect(url, returnTo, "invalid");
  }
  const botCheck = await turnstileError(form, request, env);
  if (botCheck) return redirect(url, returnTo, botCheck);
  if (!env.ANON_ID_SALT) return redirect(url, returnTo, "unavailable");

  const { submission, weightedScore } = parsed.data;
  const nowIso = new Date().toISOString();
  const raterHash = await sha256Hex(`${env.ANON_ID_SALT}:${normalizeEmail(sessionMember.email)}`);
  const scoresJson = JSON.stringify(submission.ratings);
  const note = submission.comment ?? null;
  const questId = KARMA_QUEST_BY_TARGET[submission.target_type];

  try {
    const existingMemberRow = await env.DB.prepare(
      `SELECT id FROM fan_ratings
       WHERE target_type = ? AND target_id = ? AND member_id = ?
       LIMIT 1`,
    )
      .bind(submission.target_type, submission.target_id, sessionMember.id)
      .first<{ id: number }>();

    const legacyRowsResult = await env.DB.prepare(
      `SELECT id FROM fan_ratings
       WHERE target_type = ? AND target_id = ? AND member_id IS NULL AND rater_hash = ?
       ORDER BY updated_at DESC, id DESC`,
    )
      .bind(submission.target_type, submission.target_id, raterHash)
      .all<{ id: number }>();
    const legacyRows = legacyRowsResult.results ?? [];

    const statements: D1PreparedStatement[] = [
      // If another member previously rated under this email hash before changing
      // their email, move their rater_hash to an immutable member-scoped key so
      // UNIQUE(edition, target_type, target_id, rater_hash) never blocks this member.
      env.DB.prepare(
        `UPDATE fan_ratings
         SET rater_hash = 'member:' || member_id
         WHERE edition = ? AND target_type = ? AND target_id = ?
           AND rater_hash = ? AND member_id IS NOT NULL AND member_id != ?`,
      ).bind(FAN_RATINGS_EDITION, submission.target_type, submission.target_id, raterHash, sessionMember.id),
    ];
    if (existingMemberRow) {
      // Always drop any legacy rows for the same email hash inside the batch
      // to avoid hitting dual-unique collisions.
      statements.push(
        env.DB.prepare(
          `DELETE FROM fan_ratings
           WHERE target_type = ? AND target_id = ? AND member_id IS NULL AND rater_hash = ?`,
        ).bind(submission.target_type, submission.target_id, raterHash),
      );
      statements.push(
        env.DB.prepare(
          `UPDATE fan_ratings
           SET edition = ?, rater_hash = ?, scores_json = ?, weighted_score = ?, note = ?, updated_at = ?
           WHERE id = ?`,
        ).bind(FAN_RATINGS_EDITION, raterHash, scoresJson, weightedScore, note, nowIso, existingMemberRow.id),
      );
    } else if (legacyRows.length > 0) {
      const adoptId = legacyRows[0]!.id;
      statements.push(
        env.DB.prepare(
          `DELETE FROM fan_ratings
           WHERE target_type = ? AND target_id = ? AND member_id IS NULL AND rater_hash = ? AND id != ?`,
        ).bind(submission.target_type, submission.target_id, raterHash, adoptId),
      );
      statements.push(
        env.DB.prepare(
          `UPDATE fan_ratings
           SET member_id = ?, edition = ?, scores_json = ?, weighted_score = ?, note = ?, updated_at = ?
           WHERE id = ?`,
        ).bind(sessionMember.id, FAN_RATINGS_EDITION, scoresJson, weightedScore, note, nowIso, adoptId),
      );
    } else {
      statements.push(
        env.DB.prepare(
          `DELETE FROM fan_ratings
           WHERE target_type = ? AND target_id = ? AND member_id IS NULL AND rater_hash = ?`,
        ).bind(submission.target_type, submission.target_id, raterHash),
      );
      statements.push(
        env.DB.prepare(
          `INSERT INTO fan_ratings
           (created_at, updated_at, edition, target_type, target_id, rater_hash, member_id, scores_json, weighted_score, note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(target_type, target_id, member_id) WHERE member_id IS NOT NULL
           DO UPDATE SET edition = excluded.edition, rater_hash = excluded.rater_hash,
             scores_json = excluded.scores_json, weighted_score = excluded.weighted_score,
             note = excluded.note, updated_at = excluded.updated_at`,
        ).bind(
          nowIso,
          nowIso,
          FAN_RATINGS_EDITION,
          submission.target_type,
          submission.target_id,
          raterHash,
          sessionMember.id,
          scoresJson,
          weightedScore,
          note,
        ),
      );
    }

    statements.push(
      env.DB.prepare(
        "INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, ?, ?)",
      ).bind(sessionMember.id, questId, nowIso),
      env.DB.prepare(
        "INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, 'explore_leaderboards', ?)",
      ).bind(sessionMember.id, nowIso),
    );

    await env.DB.batch(statements);
  } catch (err) {
    console.error("fan-rate: verified upsert failed:", err instanceof Error ? err.message : err);
    return redirect(url, returnTo, "delivery");
  }

  return redirect(url, thanksPath(submission.target_type));
}
