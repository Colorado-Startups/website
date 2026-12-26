// GET /api/account/activity: returns the authenticated member's verified fan
// ratings (matched by salted rater_hash when ANON_ID_SALT is configured),
// event submissions, resource suggestions, and recorded join sources.
// Email-matched queries are strictly gated on member.email_verified_at so an
// unverified signup cannot read another person's ratings or submissions.

import { ANGEL_INVESTORS_JSON_PATH } from "@cs/shared";

import { readSessionMember, sha256Hex } from "../../lib/auth";
import { json } from "../../lib/forms";

interface ActivityRatingRow {
  edition: string;
  target_type: string;
  target_id: string;
  weighted_score: number;
  created_at: string;
  updated_at?: string;
}

export async function handle(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }

  const emailVerified = member.email_verified_at !== null;
  const normalizedEmail = member.email.toLowerCase();
  const raterHash =
    emailVerified && env.ANON_ID_SALT
      ? await sha256Hex(`${env.ANON_ID_SALT}:${normalizedEmail}`)
      : null;

  const [ratings, eventSubmissions, resourceSuggestions, sources] = await Promise.all([
    emailVerified
      ? raterHash
        ? env.DB.prepare(
            `SELECT edition, target_type, target_id, weighted_score, created_at, updated_at
             FROM (
               SELECT edition, target_type, target_id, weighted_score, created_at, updated_at,
                 ROW_NUMBER() OVER (
                   PARTITION BY target_type, target_id
                   ORDER BY CASE WHEN member_id = ? THEN 0 ELSE 1 END, updated_at DESC, id DESC
                 ) AS rn
               FROM fan_ratings
               WHERE member_id = ? OR (member_id IS NULL AND rater_hash = ?)
             )
             WHERE rn = 1
             ORDER BY updated_at DESC, created_at DESC
             LIMIT 50`,
          )
            .bind(member.id, member.id, raterHash)
            .all()
        : env.DB.prepare(
            `SELECT edition, target_type, target_id, weighted_score, created_at, updated_at
             FROM (
               SELECT edition, target_type, target_id, weighted_score, created_at, updated_at,
                 ROW_NUMBER() OVER (
                   PARTITION BY target_type, target_id
                   ORDER BY updated_at DESC, id DESC
                 ) AS rn
               FROM fan_ratings
               WHERE member_id = ?
             )
             WHERE rn = 1
             ORDER BY updated_at DESC, created_at DESC
             LIMIT 50`,
          )
            .bind(member.id)
            .all()
      : Promise.resolve({ results: [] }),
    emailVerified
      ? env.DB.prepare(
          `SELECT title, start_iso, region, status, created_at
           FROM event_submissions
           WHERE lower(submitter_email) = ?
           ORDER BY created_at DESC
           LIMIT 50`,
        )
          .bind(normalizedEmail)
          .all()
      : Promise.resolve({ results: [] }),
    emailVerified
      ? env.DB.prepare(
          `SELECT name, status, created_at
           FROM resource_suggestions
           WHERE lower(submitter_email) = ?
           ORDER BY created_at DESC
           LIMIT 50`,
        )
          .bind(normalizedEmail)
          .all()
      : Promise.resolve({ results: [] }),
    env.DB.prepare(
      `SELECT source_channel, recorded_at
       FROM member_sources
       WHERE member_id = ?
       ORDER BY recorded_at ASC`,
    )
      .bind(member.id)
      .all(),
  ]);

  const rawRatings = (ratings.results ?? []) as ActivityRatingRow[];
  let activeAngelIds: Set<string> | null = null;
  if (env.ASSETS && rawRatings.some((r) => r.target_type === "angel-investor")) {
    try {
      const assetRes = await env.ASSETS.fetch(new Request(`https://assets.invalid${ANGEL_INVESTORS_JSON_PATH}`));
      if (assetRes.ok) {
        const list = (await assetRes.json()) as unknown;
        if (Array.isArray(list) && list.length > 0) {
          const ids = list
            .map((item) =>
              item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string"
                ? (item as { id: string }).id
                : "",
            )
            .filter(Boolean);
          if (ids.length > 0) activeAngelIds = new Set(ids);
        }
      }
    } catch {
      // Fail open to non-archived when asset directory is unavailable.
    }
  }

  const annotatedRatings = rawRatings.map((r) =>
    r.target_type === "angel-investor" && activeAngelIds !== null && !activeAngelIds.has(r.target_id)
      ? { ...r, archived: true }
      : r,
  );

  return json(
    {
      activity: {
        email_verified: emailVerified,
        ratings: annotatedRatings,
        event_submissions: eventSubmissions.results ?? [],
        resource_suggestions: resourceSuggestions.results ?? [],
        sources: sources.results ?? [],
      },
    },
    200,
  );
}
