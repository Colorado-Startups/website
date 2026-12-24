// POST /api/fan-rate: verified community members submit ratings in one step
// and complete Leaderbeard's matching Karma Quest. Anonymous or unverified
// voters keep the single-use email confirmation token flow. Only a salted hash
// of the email address enters D1 rating tables.

import type { FanRatingTargetType } from "@cs/shared";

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
  readSessionMember,
  sha256Hex,
  type QuestId,
} from "../lib/auth";
import { formIntake, json, redirect, turnstileError } from "../lib/forms";
import { sendTransactionalEmail } from "../lib/notify";

const ROUTE_PATH = "/api/fan-rate";
export const FAN_RATING_TOKEN_HOURS = 24;

export const KARMA_QUEST_BY_TARGET: Readonly<Record<FanRatingTargetType, QuestId>> = {
  startup: "karma_startups",
  investor: "karma_investors",
  sponsor: "karma_sponsors",
  mentor: "karma_mentors",
  contributor: "karma_contributors",
};

export function fanRatePath(targetType: unknown): string {
  return fanRatePathFor(targetType);
}

function checkEmailPath(targetType: string): string {
  return `${fanRatePathFor(targetType)}check-email/`;
}

function thanksPath(targetType: string): string {
  return `${fanRatePathFor(targetType)}thanks/`;
}

function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function handle(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
  const intake = await formIntake(request, env, {
    path: ROUTE_PATH,
    formPath: FAN_RATE_STARTUP_PATH,
    thanksPath: `${FAN_RATE_STARTUP_PATH}check-email/`,
    returnTo: (form) => fanRatePath(form.get(FAN_RATE_FIELDS.targetType)),
  });
  if (intake instanceof Response) return intake;
  const { url, form, returnTo } = intake;

  const sessionMember = await readSessionMember(env.DB, request);
  const verifiedMember = sessionMember && sessionMember.email_verified_at !== null ? sessionMember : null;

  if (verifiedMember) {
    if (!checkSameOriginCsrf(request)) {
      return json({ error: "forbidden" }, 403);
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
    const verifiedEmail = normalizeEmail(verifiedMember.email);
    const raterHash = await sha256Hex(`${env.ANON_ID_SALT}:${verifiedEmail}`);
    const nowIso = new Date().toISOString();
    const questId = KARMA_QUEST_BY_TARGET[submission.target_type];

    try {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO fan_ratings
           (created_at, updated_at, edition, target_type, target_id, rater_hash, scores_json, weighted_score, note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(edition, target_type, target_id, rater_hash)
           DO UPDATE SET scores_json=excluded.scores_json, weighted_score=excluded.weighted_score,
             note=excluded.note, updated_at=excluded.updated_at`,
        ).bind(
          nowIso,
          nowIso,
          FAN_RATINGS_EDITION,
          submission.target_type,
          submission.target_id,
          raterHash,
          JSON.stringify(submission.ratings),
          weightedScore,
          submission.comment ?? null,
        ),
        env.DB.prepare(
          `INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at)
           VALUES (?, ?, ?)`,
        ).bind(verifiedMember.id, questId, nowIso),
      ]);
    } catch (err) {
      console.error("fan-rate: verified insert failed:", err instanceof Error ? err.message : err);
      return redirect(url, returnTo, "delivery");
    }

    return redirect(url, thanksPath(submission.target_type));
  }

  const parsed = parseFanRatingForm(form);
  if (!parsed.ok) {
    console.log(`fan-rate: invalid fields ${parsed.fields.join(",")}`);
    return redirect(url, returnTo, "invalid");
  }
  const botCheck = await turnstileError(form, request, env);
  if (botCheck) return redirect(url, returnTo, botCheck);
  if (!env.ANON_ID_SALT) return redirect(url, returnTo, "unavailable");

  const { submission, raterEmail, weightedScore } = parsed.data;
  const rawToken = randomToken();
  const tokenHash = await sha256Hex(rawToken);
  const raterHash = await sha256Hex(`${env.ANON_ID_SALT}:${raterEmail}`);
  const now = new Date();
  const expires = new Date(now.getTime() + FAN_RATING_TOKEN_HOURS * 3_600_000);
  const payload = JSON.stringify({
    scores: submission.ratings,
    weighted_score: weightedScore,
    note: submission.comment ?? null,
  });

  try {
    await env.DB.prepare(
      `INSERT INTO fan_rating_tokens
       (token_hash, created_at, expires_at, edition, target_type, target_id, rater_hash, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(tokenHash, now.toISOString(), expires.toISOString(), FAN_RATINGS_EDITION, submission.target_type, submission.target_id, raterHash, payload)
      .run();
  } catch (err) {
    console.error("fan-rate: insert failed:", err instanceof Error ? err.message : err);
    return redirect(url, returnTo, "delivery");
  }

  const verifyUrl = `${url.origin}/api/verify-rating?token=${rawToken}`;
  const sent = await sendTransactionalEmail(
    env.FORM_EMAIL,
    raterEmail,
    "Confirm your Colorado Startups rating",
    [
      "Confirm your fan favorite rating with this one-time link:",
      "",
      verifyUrl,
      "",
      `The link expires in ${FAN_RATING_TOKEN_HOURS} hours.`,
      "If you did not submit this rating, ignore this email.",
    ].join("\n"),
  );
  if (!sent) {
    await env.DB.prepare("DELETE FROM fan_rating_tokens WHERE token_hash = ?").bind(tokenHash).run();
    return redirect(url, returnTo, "delivery");
  }

  return redirect(url, checkEmailPath(submission.target_type));
}
