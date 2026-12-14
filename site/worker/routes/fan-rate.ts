// POST /api/fan-rate: stores a pending rating behind a single-use email token.
// Only a salted hash of the email address enters D1.

import {
  FAN_RATE_FIELDS,
  FAN_RATE_INVESTOR_PATH,
  FAN_RATE_MENTOR_PATH,
  FAN_RATE_SPONSOR_PATH,
  FAN_RATE_STARTUP_PATH,
  FAN_RATINGS_EDITION,
  parseFanRatingForm,
} from "../../src/lib/leaderboard/fan-rating";
import { formIntake, redirect, turnstileError } from "../lib/forms";
import { sendTransactionalEmail } from "../lib/notify";

const ROUTE_PATH = "/api/fan-rate";
export const FAN_RATING_TOKEN_HOURS = 24;

export function fanRatePath(targetType: unknown): string {
  if (targetType === "investor") return FAN_RATE_INVESTOR_PATH;
  if (targetType === "sponsor") return FAN_RATE_SPONSOR_PATH;
  if (targetType === "mentor") return FAN_RATE_MENTOR_PATH;
  return FAN_RATE_STARTUP_PATH;
}

function checkEmailPath(targetType: string): string {
  const base =
    targetType === "investor"
      ? "/investors"
      : targetType === "sponsor"
        ? "/sponsor-leaderboard"
        : targetType === "mentor"
          ? "/mentors"
          : "/leaderboard";
  return `${base}/rate/check-email/`;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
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
