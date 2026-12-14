// GET /api/verify-rating: turns one emailed token into one verified rating.
// The token is single-use, and its payload is wiped after use.

import { fanRatePath } from "./fan-rate";
import { redirect } from "../lib/forms";

export const FAN_RATING_TOKEN_PURGE_DAYS = 7;

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

interface TokenRow {
  created_at: string;
  expires_at: string;
  used_at: string | null;
  edition: string;
  target_type: string;
  target_id: string;
  rater_hash: string;
  payload: string;
}

function rateError(url: URL, targetType: string, error: "invalid" | "expired"): Response {
  return redirect(url, fanRatePath(targetType), error);
}

/** Deletes expired or used tokens older than the retention window. */
export async function purgeExpiredRatingTokens(db: D1Database): Promise<number> {
  const cutoff = new Date(Date.now() - FAN_RATING_TOKEN_PURGE_DAYS * 86_400_000).toISOString();
  const now = new Date().toISOString();
  const result = await db
    .prepare("DELETE FROM fan_rating_tokens WHERE created_at < ? AND (used_at IS NOT NULL OR expires_at < ?)")
    .bind(cutoff, now)
    .run();
  return result.meta.changes ?? 0;
}

export async function handle(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  if (!/^[0-9a-f]{64}$/.test(token)) return rateError(url, "startup", "invalid");
  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare("SELECT * FROM fan_rating_tokens WHERE token_hash = ?").bind(tokenHash).first<TokenRow>();
  if (!row) return rateError(url, "startup", "invalid");
  const now = new Date();
  if (row.used_at !== null) return rateError(url, row.target_type, "invalid");
  if (row.expires_at <= now.toISOString()) return rateError(url, row.target_type, "expired");

  let payload: { scores?: Record<string, number>; weighted_score?: number; note?: string | null };
  try {
    payload = JSON.parse(row.payload) as typeof payload;
  } catch {
    payload = {};
  }
  if (!payload.scores || typeof payload.weighted_score !== "number") return rateError(url, row.target_type, "invalid");

  const timestamp = now.toISOString();
  try {
    const [, claimed] = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO fan_ratings
         (created_at, updated_at, edition, target_type, target_id, rater_hash, scores_json, weighted_score, note)
         SELECT created_at, ?, edition, target_type, target_id, rater_hash, ?, ?, ?
         FROM fan_rating_tokens
         WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?
         ON CONFLICT(edition, target_type, target_id, rater_hash)
         DO UPDATE SET scores_json=excluded.scores_json, weighted_score=excluded.weighted_score,
           note=excluded.note, updated_at=excluded.updated_at`,
      ).bind(
        timestamp,
        JSON.stringify(payload.scores),
        payload.weighted_score,
        payload.note ?? null,
        tokenHash,
        timestamp,
      ),
      env.DB.prepare(
        "UPDATE fan_rating_tokens SET used_at = ?, payload = '{}' WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?",
      ).bind(timestamp, tokenHash, timestamp),
    ]);
    if ((claimed?.meta.changes ?? 0) !== 1) return rateError(url, row.target_type, "invalid");
  } catch (err) {
    console.error("verify-rating: write failed:", err instanceof Error ? err.message : err);
    return rateError(url, row.target_type, "invalid");
  }

  const basePath =
    row.target_type === "investor"
      ? "/investors"
      : row.target_type === "sponsor"
        ? "/sponsor-leaderboard"
        : row.target_type === "mentor"
          ? "/mentors"
          : "/leaderboard";
  return redirect(url, `${basePath}/rate/thanks/`);
}
